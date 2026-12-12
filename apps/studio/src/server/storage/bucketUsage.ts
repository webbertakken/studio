import { Text } from '../../shared/kernel'
/**
 * Pure aggregation of R2 object listings into a human-readable usage breakdown.
 *
 * Storage keys follow `{game}/{type}/{name}/{file}` where file is one of:
 *   - `v{n}.{ext}`     — an immutable versioned copy (kept forever)
 *   - `latest.{ext}`   — a full duplicate of the current version's bytes
 *   - `_meta.json`     — the asset's version metadata
 *
 * The breakdown surfaces *why* the bucket is large: how much is old versions, how much is the
 * duplicated `latest` copies, and which assets/games dominate.
 */

export type R2ObjectSummary = {
  readonly key: string
  readonly size: number
}

type UsageBucket = {
  readonly objects: number
  readonly bytes: number
}

type AssetGroup = UsageBucket & {
  readonly name: string
}

type TopAsset = UsageBucket & {
  readonly prefix: string
  readonly versions: number
}

type AssetKind = 'versioned' | 'latest' | 'meta' | 'other'

export type BucketUsage = {
  readonly totalObjects: number
  readonly totalBytes: number
  readonly byKind: Record<AssetKind, UsageBucket>
  readonly byGame: ReadonlyArray<AssetGroup>
  readonly topAssets: ReadonlyArray<TopAsset>
}

const VERSIONED = /\/v\d+\.[^/]+$/
const LATEST = /\/latest\.[^/]+$/

export const classifyAssetKey = (key: string): AssetKind => {
  if (key.endsWith('_meta.json')) return 'meta'
  if (LATEST.test(key)) return 'latest'
  if (VERSIONED.test(key)) return 'versioned'
  return 'other'
}

/** The `{game}/{type}/{name}` prefix for an asset, or the whole key if it has no asset shape. */
const assetPrefixOf = (key: string): string => {
  const segments = key.split('/')
  return segments.length >= 4 ? segments.slice(0, 3).join('/') : key
}

const emptyBucket = (): UsageBucket => ({ objects: 0, bytes: 0 })
const add = (bucket: UsageBucket, size: number): UsageBucket => ({
  objects: bucket.objects + 1,
  bytes: bucket.bytes + size,
})

/**
 * Aggregate a flat list of R2 objects into a usage breakdown.
 *
 * @param topAssetLimit how many of the largest assets to surface (default 20)
 */
export const summariseBucketUsage = (
  objects: ReadonlyArray<R2ObjectSummary>,
  topAssetLimit = 20,
): BucketUsage => {
  const byKind: Record<AssetKind, UsageBucket> = {
    versioned: emptyBucket(),
    latest: emptyBucket(),
    meta: emptyBucket(),
    other: emptyBucket(),
  }
  const games = new Map<string, UsageBucket>()
  const assets = new Map<string, TopAsset>()

  let totalObjects = 0
  let totalBytes = 0

  for (const object of objects) {
    totalObjects += 1
    totalBytes += object.size

    const kind = classifyAssetKey(object.key)
    byKind[kind] = add(byKind[kind], object.size)

    const game = Text.nonEmpty(object.key.split('/')[0]) ?? '(root)'
    games.set(game, add(games.get(game) ?? emptyBucket(), object.size))

    const prefix = assetPrefixOf(object.key)
    const existing = assets.get(prefix) ?? { prefix, objects: 0, bytes: 0, versions: 0 }
    assets.set(prefix, {
      prefix,
      objects: existing.objects + 1,
      bytes: existing.bytes + object.size,
      versions: existing.versions + (kind === 'versioned' ? 1 : 0),
    })
  }

  const byGame = [...games.entries()]
    .map(([name, bucket]) => ({ name, ...bucket }))
    .toSorted((a, b) => b.bytes - a.bytes)

  const topAssets = [...assets.values()]
    .toSorted((a, b) => b.bytes - a.bytes)
    .slice(0, topAssetLimit)

  return { totalObjects, totalBytes, byKind, byGame, topAssets }
}
