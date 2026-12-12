import { BRAINSTORM_GAME_ID } from '../../shared/brainstorm/limits'

/** The buckets a finished job's file may be stored in. */
export type AssetBuckets = {
  readonly STUDIO_ASSETS: R2Bucket
  /** Brainstorming's pictures, in western Europe beside D1 and the workers (brainstorming.md, Pictures). */
  readonly BRAINSTORM_PICTURES: R2Bucket
}

/** The games whose files live outside `STUDIO_ASSETS`, and the bucket each uses. */
const OWN_BUCKETS: ReadonlyMap<string, keyof AssetBuckets> = new Map([
  [BRAINSTORM_GAME_ID, 'BRAINSTORM_PICTURES'],
])

/** The bucket a game's generated files live in (asset-storage.md, Unversioned games). */
export const assetBucketOf = (buckets: AssetBuckets, gameId: string): R2Bucket =>
  buckets[OWN_BUCKETS.get(gameId) ?? 'STUDIO_ASSETS']
