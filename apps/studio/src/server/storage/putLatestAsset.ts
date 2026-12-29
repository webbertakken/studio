/**
 * One unversioned R2 write (docs/specs/009-generation/generation-queue.md, "Completion"): the
 * asset's `latest` object and nothing else, no versions and no `_meta.json`. For games whose assets
 * are made once and never rolled back (Brainstorming's pictures), so a completion stores a picture
 * with one put instead of `uploadAsset`'s three waits in a row.
 */
import { admitAsset, type IncomingAsset } from './admitAsset'
import { buildLatestKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

/** Write `data` to the asset's `latest.<ext>` key; answers the key. */
export async function putLatestAsset(bucket: R2Bucket, input: IncomingAsset): Promise<string> {
  const contentType = admitAsset(input)
  const key = buildLatestKey(input.game, input.type, input.name, input.ext)
  await retryTransientR2Op(() => bucket.put(key, input.data, { httpMetadata: { contentType } }), {
    label: `put ${key}`,
  })
  return key
}
