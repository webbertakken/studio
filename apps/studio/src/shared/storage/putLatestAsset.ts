/**
 * One unversioned R2 write (docs/specs/015-studio/asset-storage.md, "Unversioned games"): the
 * asset's `latest` object and nothing else, no versions and no `_meta.json`. For games whose assets
 * are made once and never rolled back (Brainstorming's pictures), so a completion stores a picture
 * with one put instead of `uploadAsset`'s five calls in a row.
 */
import { buildLatestKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

export type LatestAssetInput = {
  readonly game: string
  readonly type: string
  readonly name: string
  readonly data: ArrayBuffer
  readonly contentType: string
  readonly ext: string
}

/** Write `data` to the asset's `latest.<ext>` key; answers the key. */
export async function putLatestAsset(bucket: R2Bucket, input: LatestAssetInput): Promise<string> {
  const key = buildLatestKey(input.game, input.type, input.name, input.ext)
  await retryTransientR2Op(
    () => bucket.put(key, input.data, { httpMetadata: { contentType: input.contentType } }),
    { label: `put ${key}` },
  )
  return key
}
