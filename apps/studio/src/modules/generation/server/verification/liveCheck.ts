/**
 * Persist the result of a live verification run (D.3) onto the model
 * row so the Models panel can show the "✓ live" badge.
 *
 * Called from the multipart `/complete` route when a job whose
 * `gameId === '_verification'` finishes.  Kept as a small pure-ish
 * helper (D1 in, no env) so the write-back is unit-tested away from
 * the R2 upload path it rides on.
 */
import { eq } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { studioModels } from '../../../../server/db/graphicsSchema'
import type { ModelLiveCheck } from '../../../../shared/registry/views'

/** The synthetic gameId that marks a verification job. */
export const VERIFICATION_GAME_ID = '_verification'

export async function writeLiveCheckResult(
  database: GraphicsDatabase,
  modelId: string,
  result: ModelLiveCheck,
): Promise<void> {
  await database
    .update(studioModels)
    .set({ liveCheckJson: JSON.stringify(result) })
    .where(eq(studioModels.id, modelId))
    .run()
}
