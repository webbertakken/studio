import type { JobQueueStatus } from './worker'

/** Job counts per queue status for one game, as served by `GET /api/v1/generation/stats`. */
export type QueueStats = { readonly total: number } & Readonly<Record<JobQueueStatus, number>>

/** Count jobs per queue status. */
export function countQueueStats(jobs: Iterable<{ readonly status: JobQueueStatus }>): QueueStats {
  const counts: Record<JobQueueStatus, number> = {
    pending: 0,
    queued: 0,
    claimed: 0,
    done: 0,
    failed: 0,
  }
  let total = 0
  for (const job of jobs) {
    total++
    counts[job.status]++
  }
  return { total, ...counts }
}
