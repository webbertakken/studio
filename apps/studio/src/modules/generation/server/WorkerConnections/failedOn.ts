/**
 * The machines a job failed on, each with `Date.now()` of its latest failure (worker-pool.md, "Another try, another
 * worker"), as the job's row keeps them.
 */
import { type SQL, sql } from 'drizzle-orm'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { Codec } from '../../../../shared/kernel'

/**
 * How long a machine leaves a job it failed to the others. It ends, so a job whose only other machine always declines
 * it still gets its tries. Longer than a few songs or pictures take, for a machine that is busy; safe range 5 minutes
 * to 2 hours.
 */
export const LEFT_TO_OTHERS_MS = 30 * 60_000

export type FailedOn = Readonly<Record<string, number>>

const decode = Codec.record(Codec.number)

export const FailedOn = {
  read: (stored: string | null): FailedOn => {
    if (stored === null) return {}
    try {
      const decoded = decode(JSON.parse(stored))
      return decoded.ok ? decoded.value : {}
    } catch {
      return {}
    }
  },

  /** The column's next value once the job failed on `workerId` at `now`. */
  with: (workerId: string, now: number): SQL =>
    sql`json_patch(coalesce(${graphicsJobs.failedOn}, '{}'), ${JSON.stringify({ [workerId]: now })})`,

  /** Whether a job never failed on `workerId`, or so long ago that it has it again as anybody. */
  isNotRecentSql: (workerId: string, now: number): SQL => {
    const path = `$.${JSON.stringify(workerId)}`
    return sql`coalesce(CASE WHEN json_valid(${graphicsJobs.failedOn})
      THEN json_extract(${graphicsJobs.failedOn}, ${path}) END, 0) <= ${now - LEFT_TO_OTHERS_MS}`
  },

  /** Whether the job failed on `workerId` so lately that others come first. */
  isRecent: (failedOn: FailedOn, workerId: string, now: number): boolean => {
    const failedAt = failedOn[workerId]
    return failedAt !== undefined && now - failedAt < LEFT_TO_OTHERS_MS
  },
} as const
