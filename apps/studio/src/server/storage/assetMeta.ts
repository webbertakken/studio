/**
 * Functions for reading and writing _meta.json in R2.
 * Each asset directory stores a sibling _meta.json that tracks version history.
 */
import { requireDecodedBody } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'
import { decodeAssetMeta, type AssetMeta } from '../../shared/types/asset'
import { buildMetaKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

/** An asset's meta as it was read (null for a new asset), and what a write built on it must find unchanged. */
export type AssetMetaRead = { readonly meta: AssetMeta | null; readonly unchanged: R2Conditional }

/** Reads the _meta.json for an asset, so that `updateAssetMeta` can build on it without reading it again. */
export const readAssetMeta = async (
  bucket: R2Bucket,
  game: string,
  type: string,
  name: string,
): Promise<AssetMetaRead> => {
  const key = buildMetaKey(game, type, name)
  // `_meta.json` is a single hot object rewritten on every upload and read on every version list,
  // so it is a prime candidate for R2's per-object rate limits (10058) — retry transient blips.
  const object = await retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
  if (!object) return { meta: null, unchanged: { etagDoesNotMatch: '*' } }
  const meta = await requireDecodedBody(object, decodeAssetMeta, `Asset meta ${key}`)
  return { meta, unchanged: { etagMatches: object.etag } }
}

/** Reads the _meta.json for an asset. Returns null if no meta exists (new asset). */
export const getAssetMeta = async (
  bucket: R2Bucket,
  game: string,
  type: string,
  name: string,
): Promise<AssetMeta | null> => (await readAssetMeta(bucket, game, type, name)).meta

/** Consecutive lost write races on one `_meta.json` before an update gives up. */
const MAX_META_UPDATE_ATTEMPTS = 10

/**
 * Read-modify-write of an asset's _meta.json that never loses a concurrent change: the write is
 * conditional on the etag that was read (or on the object still being absent), and a lost race
 * re-reads and re-applies `update`. `update` must therefore be idempotent. A caller that has read
 * the meta already hands it over as `lastRead`, which spares the first read. Returns the meta that
 * was stored.
 */
export const updateAssetMeta = async (
  bucket: R2Bucket,
  game: string,
  type: string,
  name: string,
  update: (existing: AssetMeta | null) => AssetMeta,
  lastRead?: AssetMetaRead,
): Promise<AssetMeta> => {
  const key = buildMetaKey(game, type, name)
  for (let attempt = 1; attempt <= MAX_META_UPDATE_ATTEMPTS; attempt++) {
    const { meta, unchanged } =
      attempt === 1 && lastRead ? lastRead : await readAssetMeta(bucket, game, type, name)
    const next = update(meta)
    const written = await retryTransientR2Op(
      () =>
        bucket.put(key, JSON.stringify(next), {
          httpMetadata: { contentType: 'application/json' },
          onlyIf: unchanged,
        }),
      { label: `put ${key}` },
    )
    if (written) return next
    telemetry.transient('assets', 'Asset meta changed during update; retrying', {
      key,
      attempt,
    })
  }
  throw new Error(`${key} changed under ${MAX_META_UPDATE_ATTEMPTS} consecutive updates`)
}

/** The lowest version number above every version the meta records (1 for a new asset). */
export const nextUnusedVersion = (meta: AssetMeta | null): number =>
  Math.max(0, ...(meta?.versions.map((entry) => entry.version) ?? [])) + 1

/**
 * Records `version` as the asset's current version. Idempotent: an already recorded version keeps
 * its original entry.
 */
export const recordVersion = (
  existing: AssetMeta | null,
  version: number,
  createdBy: string,
): AssetMeta => {
  const versions = existing?.versions ?? []
  if (versions.some((entry) => entry.version === version)) {
    return { currentVersion: version, versions }
  }
  const entry = { version, createdAt: new Date().toISOString(), createdBy }
  return {
    currentVersion: version,
    versions: [...versions, entry].toSorted((left, right) => left.version - right.version),
  }
}
