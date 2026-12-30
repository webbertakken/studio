/**
 * Persist the result of a live verification run (D.3) onto the model
 * row so the Models panel can show the "✓ live" badge.
 *
 * Called from the multipart `/complete` route when a job whose
 * `gameId === '_verification'` finishes.  Kept as a small pure-ish
 * helper (D1 in, no env) so the write-back is unit-tested away from
 * the R2 upload path it rides on.
 */
import { and, eq } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import type { ModelLiveCheck } from '../../../../shared/registry/views'

/** The synthetic gameId that marks a verification job. */
export const VERIFICATION_GAME_ID = '_verification'

/** The same of a job whose result is JSON, which leaves no file to show: its model answered. */
export const writeJsonLiveCheck = async (
  database: GraphicsDatabase,
  jobId: string,
): Promise<void> => {
  const job = await database
    .select({ model: graphicsJobs.model })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.gameId, VERIFICATION_GAME_ID)))
    .get()
  if (job?.model)
    await writeLiveCheckResult(database, job.model, { ok: true, ranAt: new Date().toISOString() })
}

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
