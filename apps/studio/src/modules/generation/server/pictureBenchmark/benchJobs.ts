// The jobs by which a benchmark has the studio's own machines work (picture-benchmark.md, "Its jobs").
import { and, eq, inArray } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { storedRecord } from '../../../../shared/storedJson'
import { BENCH_JOB_GAME_ID } from '../../../../shared/types/bench'

/** Whether the job `id` is waiting or at work, and its own task asks for the picture at `path`. */
const asksFor = async (database: GraphicsDatabase, id: string, path: string): Promise<boolean> => {
  const job = await database
    .select({ task: graphicsJobs.task })
    .from(graphicsJobs)
    .where(
      and(
        eq(graphicsJobs.id, id),
        eq(graphicsJobs.gameId, BENCH_JOB_GAME_ID),
        inArray(graphicsJobs.status, ['queued', 'claimed']),
      ),
    )
    .get()
  const asked = job === undefined ? undefined : storedRecord(job.task)['refImageUrl']
  return typeof asked === 'string' && URL.canParse(asked) && new URL(asked).pathname === path
}

export const BenchJobs = { asksFor } as const
