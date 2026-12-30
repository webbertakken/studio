/**
 * One unversioned R2 write (docs/specs/009-generation/generation-queue.md, "Completion"): the
 * asset's `latest` object and nothing else, no versions and no `_meta.json`: one wait instead of
 * `uploadAsset`'s three in a row, and a machine takes its next job only after it.
 */
import { AUDITION_FOLDER } from '../../shared/audition/auditionApi'
import { BRAINSTORM_GAME_ID } from '../../shared/brainstorm/limits'
import { admitAsset, type IncomingAsset } from './admitAsset'
import { buildLatestKey } from './assetPath'
import { retryTransientR2Op } from './retryTransientR2Op'

/** The projects whose files are made once and never rolled back: a brainstorm's pictures, and the sounds and songs Audition copies into its games. */
export const UNVERSIONED_PROJECTS: ReadonlySet<string> = new Set([
  BRAINSTORM_GAME_ID,
  AUDITION_FOLDER,
])

/** Write `data` to the asset's `latest.<ext>` key; answers the key. */
export async function putLatestAsset(bucket: R2Bucket, input: IncomingAsset): Promise<string> {
  const contentType = admitAsset(input)
  const key = buildLatestKey(input.game, input.type, input.name, input.ext)
  await retryTransientR2Op(() => bucket.put(key, input.data, { httpMetadata: { contentType } }), {
    label: `put ${key}`,
  })
  return key
}
