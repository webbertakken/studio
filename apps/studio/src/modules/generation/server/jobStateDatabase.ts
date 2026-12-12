/**
 * D1 persistence layer for the pull-based job queue.
 *
 * The previous push-based proxy model had multiple tables (graphicsJobs +
 * batches + proxyRegistrations).  This module only needs graphicsJobs;
 * worker registrations and logs live in their own helpers.
 */
import { D1Statement } from '../../../shared/kernel'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs } from '../../../server/db/graphicsSchema'
import type { GraphicsJob } from '../../../server/db/graphicsSchema'
import type { GraphicsJob as DomainGraphicsJob } from '../../../shared'
import { nowIso } from './routes/timestamps'

/** Load all persisted job rows for a game, keyed by job ID */
export async function loadJobState(
  database: GraphicsDatabase,
  gameId: string,
): Promise<Map<string, GraphicsJob>> {
  const results = await database.select().from(graphicsJobs).where(eq(graphicsJobs.gameId, gameId))

  const map = new Map<string, GraphicsJob>()
  for (const row of results) {
    map.set(row.id, row)
  }
  return map
}

/** Mutable fields we persist alongside a job's identity. */
type PersistableJob = Pick<DomainGraphicsJob, 'id' | 'status' | 'attempts' | 'profileKey'> & {
  vramGbEstimate?: number | undefined
  generatedAt?: string | undefined
  model?: string | undefined
  /** JSON-encoded `ModelSource` resolved from `modelRegistry.ts`. */
  modelSource?: string | null | undefined
  /**
   * JSON-encoded `WorkerTaskPayload` (kind + per-kind params).
   * Carries the studio game's asset-specific defaults (e.g.
   * `width=768, height=512` for game-of-elements) through to the
   * worker so it isn't stuck with the model's cliDefaults.
   */
  task?: string | null | undefined
  lastError?: string | undefined
  prompt?: string | undefined
  generationMeta?: string | undefined
  claimedBy?: string | undefined
  claimedAt?: string | undefined
  startedAt?: string | undefined
  completedAt?: string | undefined
  lastWorkerId?: string | undefined
}

/** Persist a single job's mutable state (upsert) */
export async function persistJobState(
  database: GraphicsDatabase,
  gameId: string,
  job: PersistableJob,
): Promise<void> {
  await database
    .insert(graphicsJobs)
    .values({
      id: job.id,
      gameId,
      status: job.status,
      generatedAt: job.generatedAt ?? null,
      model: job.model ?? null,
      modelSource: job.modelSource ?? null,
      task: job.task ?? null,
      vramGbEstimate: job.vramGbEstimate ?? 0,
      attempts: job.attempts,
      lastError: job.lastError ?? null,
      prompt: job.prompt ?? null,
      generationMeta: job.generationMeta ?? null,
      claimedBy: job.claimedBy ?? null,
      claimedAt: job.claimedAt ?? null,
      startedAt: job.startedAt ?? null,
      completedAt: job.completedAt ?? null,
      lastWorkerId: job.lastWorkerId ?? null,
      profileKey: job.profileKey ?? 'default',
      updatedAt: nowIso(),
    })
    .onConflictDoUpdate({
      target: [graphicsJobs.gameId, graphicsJobs.id],
      set: {
        status: sql`excluded.status`,
        generatedAt: sql`excluded.generatedAt`,
        model: sql`excluded.model`,
        modelSource: sql`excluded.modelSource`,
        task: sql`excluded.task`,
        vramGbEstimate: sql`excluded.vramGbEstimate`,
        attempts: sql`excluded.attempts`,
        lastError: sql`excluded.lastError`,
        prompt: sql`excluded.prompt`,
        generationMeta: sql`excluded.generationMeta`,
        claimedBy: sql`excluded.claimedBy`,
        claimedAt: sql`excluded.claimedAt`,
        startedAt: sql`excluded.startedAt`,
        completedAt: sql`excluded.completedAt`,
        lastWorkerId: sql`excluded.lastWorkerId`,
        profileKey: sql`excluded.profileKey`,
        updatedAt: sql`excluded.updatedAt`,
      },
    })
    .run()
}

/** Delete job rows — all for a game if no jobIds provided, specific ones otherwise */
export async function deleteJobState(
  database: GraphicsDatabase,
  gameId: string,
  jobIds?: string[],
): Promise<void> {
  if (!jobIds || jobIds.length === 0) {
    await database.delete(graphicsJobs).where(eq(graphicsJobs.gameId, gameId)).run()
    return
  }

  for (const chunk of D1Statement.inLists(jobIds)) {
    await database
      .delete(graphicsJobs)
      .where(and(eq(graphicsJobs.gameId, gameId), inArray(graphicsJobs.id, chunk)))
      .run()
  }
}
