/**
 * Put an earlier version back on an asset's mutable `latest` alias: the rollback route's copy, and
 * the undo of an upload whose change was refused (a recomposite whose served photos could not be
 * derived), so the alias again shows what the stored `latest.*?v=N` path names.
 */
import { AssetFolder } from './assetFolder'
import { getAssetMeta, updateAssetMeta } from './assetMeta'
import { buildLatestKey, buildVersionedKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

export type LatestAsset = AssetFolder & { readonly ext: string }

/** Copy version `version` onto the latest alias; false when that version's object is gone. */
export async function rollbackLatest(
  bucket: R2Bucket,
  asset: LatestAsset,
  version: number,
): Promise<boolean> {
  AssetFolder.hold(asset)
  const { game, type, name, ext } = asset
  const meta = await getAssetMeta(bucket, game, type, name)
  if (!meta?.versions.some((entry) => entry.version === version)) return false
  const versionedKey = buildVersionedKey(game, type, name, version, ext)
  const versioned = await retryTransientR2Op(() => bucket.get(versionedKey), {
    label: `get ${versionedKey}`,
  })
  if (!versioned) return false
  // Buffer once: `R2Object.body` is a single-use stream, and a retried put must replay the bytes.
  const bytes = await versioned.arrayBuffer()
  const latestKey = buildLatestKey(game, type, name, ext)
  await retryTransientR2Op(
    () =>
      bucket.put(
        latestKey,
        bytes,
        versioned.httpMetadata === undefined ? {} : { httpMetadata: versioned.httpMetadata },
      ),
    { label: `put ${latestKey}` },
  )
  // Point meta at the restored version without dropping a version recorded meanwhile.
  await updateAssetMeta(bucket, game, type, name, (existing) => ({
    ...(existing ?? meta),
    currentVersion: version,
  }))
  return true
}

const LATEST_PATH = /\/assets\/([^/]+)\/([^/]+)\/([^/]+)\/latest\.(\w+)\?(?:.*&)?v=(\d+)(?:&|$)/

/** Restore the version a stored `…/assets/<game>/<type>/<name>/latest.<ext>?v=N` path names. */
export async function restoreLatestAlias(bucket: R2Bucket, path: string | null): Promise<boolean> {
  const [, gameSegment, type, name, extension, version] =
    (path === null ? null : LATEST_PATH.exec(path)) ?? []
  if (
    gameSegment === undefined ||
    type === undefined ||
    name === undefined ||
    extension === undefined ||
    version === undefined
  ) {
    return false
  }
  return rollbackLatest(bucket, { game: gameSegment, type, name, ext: extension }, Number(version))
}
