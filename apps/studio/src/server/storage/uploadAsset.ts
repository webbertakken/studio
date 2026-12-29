/**
 * Uploads an asset to R2 with automatic versioning.
 * Every upload takes the next unused version (never overwriting one, even after a rollback moved
 * `currentVersion` back), updates `latest`, and records the version in _meta.json.
 */
import { admitAsset, type IncomingAsset } from './admitAsset'
import { nextUnusedVersion, readAssetMeta, recordVersion, updateAssetMeta } from './assetMeta'
import { buildVersionedKey, buildLatestKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

type UploadAssetParams = IncomingAsset & { readonly createdBy: string }

type UploadAssetResult = {
  readonly version: number
  readonly versionedKey: string
  readonly latestKey: string
}

/** Version numbers an upload tries past its first candidate before giving up. */
const MAX_VERSION_CLAIM_ATTEMPTS = 20

/**
 * Writes the file to the first free version key from `firstCandidate` upwards. The put only
 * succeeds while the key is absent, so a version object is never overwritten, and two concurrent
 * uploads can never claim the same number.
 */
const claimVersion = async (
  bucket: R2Bucket,
  { game, type, name, ext, data }: UploadAssetParams,
  contentType: string,
  firstCandidate: number,
): Promise<{ version: number; versionedKey: string }> => {
  const lastCandidate = firstCandidate + MAX_VERSION_CLAIM_ATTEMPTS
  for (let version = firstCandidate; version <= lastCandidate; version++) {
    const versionedKey = buildVersionedKey(game, type, name, version, ext)
    const written = await retryTransientR2Op(
      () =>
        bucket.put(versionedKey, data, {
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
  const contentType = admitAsset(params)
  const { game, type, name, data, ext, createdBy } = params

  // A worker holds its next job until its last result is stored, so every wait here idles a GPU.
  const read = await readAssetMeta(bucket, game, type, name)

  // Both files come straight from the source bytes: reading a key that was just written makes R2
  // refuse "simultaneous reads on the same object" (10058).
  const latestKey = buildLatestKey(game, type, name, ext)
  const [{ version, versionedKey }] = await Promise.all([
    claimVersion(bucket, params, contentType, nextUnusedVersion(read.meta)),
    retryTransientR2Op(() => bucket.put(latestKey, data, { httpMetadata: { contentType } }), {
      label: `put ${latestKey}`,
    }),
  ])

  // Last, so a recorded version always has its files.
  await updateAssetMeta(
    bucket,
    game,
    type,
    name,
    (existing) => recordVersion(existing, version, createdBy),
    read,
  )

  return { version, versionedKey, latestKey }
}
