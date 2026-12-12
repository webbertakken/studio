/**
 * Uploads an asset to R2 with automatic versioning.
 * Every upload takes the next unused version (never overwriting one, even after a rollback moved
 * `currentVersion` back), updates `latest`, and records the version in _meta.json.
 */
import { getAssetMeta, nextUnusedVersion, recordVersion, updateAssetMeta } from './assetMeta'
import { buildVersionedKey, buildLatestKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

type UploadAssetParams = {
  readonly game: string
  readonly type: string
  readonly name: string
  readonly data: ArrayBuffer | ReadableStream
  readonly contentType: string
  readonly ext: string
  readonly createdBy: string
}

type UploadAssetResult = {
  readonly version: number
  readonly versionedKey: string
  readonly latestKey: string
}

/** Version numbers an upload tries past its first candidate before giving up. */
const MAX_VERSION_CLAIM_ATTEMPTS = 20

/**
 * Writes `bytes` to the first free version key from `firstCandidate` upwards. The put only
 * succeeds while the key is absent, so a version object is never overwritten, and two concurrent
 * uploads can never claim the same number.
 */
const claimVersion = async (
  bucket: R2Bucket,
  params: UploadAssetParams,
  firstCandidate: number,
  bytes: ArrayBuffer,
): Promise<{ version: number; versionedKey: string }> => {
  const { game, type, name, ext, contentType } = params
  const lastCandidate = firstCandidate + MAX_VERSION_CLAIM_ATTEMPTS
  for (let version = firstCandidate; version <= lastCandidate; version++) {
    const versionedKey = buildVersionedKey(game, type, name, version, ext)
    const written = await retryTransientR2Op(
      () =>
        bucket.put(versionedKey, bytes, {
          httpMetadata: { contentType },
          onlyIf: { etagDoesNotMatch: '*' },
        }),
      { label: `put ${versionedKey}` },
    )
    if (written) return { version, versionedKey }
  }
  throw new Error(
    `${game}/${type}/${name}: no free version in v${firstCandidate}..v${lastCandidate}`,
  )
}

export const uploadAsset = async (
  bucket: R2Bucket,
  params: UploadAssetParams,
): Promise<UploadAssetResult> => {
  const { game, type, name, data, contentType, ext, createdBy } = params

  // Write the versioned copy and the stable `latest` alias straight from the source bytes, avoiding
  // the old copy-via-get path (put versioned -> get versioned -> put latest) that read a hot,
  // just-written key and triggered R2 "simultaneous reads on the same object" (10058). The body is
  // normalised to an ArrayBuffer first: retries replay the same body, and a ReadableStream can only
  // be consumed once, so a transient-error retry of a stream put would otherwise fail.
  const bytes = data instanceof ReadableStream ? await new Response(data).arrayBuffer() : data

  const existingMeta = await getAssetMeta(bucket, game, type, name)
  const { version, versionedKey } = await claimVersion(
    bucket,
    params,
    nextUnusedVersion(existingMeta),
    bytes,
  )

  const latestKey = buildLatestKey(game, type, name, ext)
  await retryTransientR2Op(() => bucket.put(latestKey, bytes, { httpMetadata: { contentType } }), {
    label: `put ${latestKey}`,
  })

  await updateAssetMeta(bucket, game, type, name, (existing) =>
    recordVersion(existing, version, createdBy),
  )

  return { version, versionedKey, latestKey }
}
