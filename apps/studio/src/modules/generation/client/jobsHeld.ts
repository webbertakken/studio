// The jobs a page holds as it is scrolled (information-architecture.md, Jobs). The newest hundred are read again on every
// beat and the older ones once; whatever happens to a job brings it to the front, so the two can be kept as one list.
import type { GlobalJobView } from '../../../shared/types/worker'

/** Jobs that are read at once. */
export const JOBS_PER_READ = 100

export type JobsHeld = {
  /** The newest jobs, as they were last read. */
  readonly newest: ReadonlyArray<GlobalJobView>
  /** Every job the page holds, the newest first. */
  readonly jobs: ReadonlyArray<GlobalJobView>
  /** Whether the oldest job is among them. */
  readonly ended: boolean
}

const changedAt = (job: GlobalJobView): string => job.updatedAt ?? ''

const of = (newest: ReadonlyArray<GlobalJobView>): JobsHeld => ({
  newest,
  jobs: newest,
  ended: newest.length < JOBS_PER_READ,
})

/** `newer`, and after it what `older` holds besides. */
const joined = (
  newer: ReadonlyArray<GlobalJobView>,
  older: ReadonlyArray<GlobalJobView>,
): ReadonlyArray<GlobalJobView> => {
  const known = new Set(newer.map((job) => job.id))
  return [...newer, ...older.filter((job) => !known.has(job.id))]
}

export const JobsHeld = {
  of,

  /**
   * The newest jobs read again. A job that left them for a newer one stays, as it is older now; one that should stand
   * among them and does not is gone. When every one of them changed since, jobs may lie between: the list starts anew.
   */
  renewed: (held: JobsHeld, newest: ReadonlyArray<GlobalJobView>): JobsHeld => {
    const last = newest.at(-1)
    if (!last || newest.length < JOBS_PER_READ || held.jobs.length <= held.newest.length)
      return of(newest)
    const reaches = held.jobs.some(
      (job) => job.id === last.id && changedAt(job) === changedAt(last),
    )
    if (!reaches) return of(newest)
    const older = held.jobs.filter((job) => changedAt(job) <= changedAt(last))
    return { newest, jobs: joined(newest, older), ended: held.ended }
  },

  /** With the jobs that were read after the ones it holds. */
  grown: (held: JobsHeld, older: ReadonlyArray<GlobalJobView>): JobsHeld => ({
    ...held,
    jobs: joined(held.jobs, older),
    ended: older.length < JOBS_PER_READ,
  }),

  /** Without a job that somebody ran again or cancelled; the next read brings it back where it belongs. */
  without: (held: JobsHeld, id: string): JobsHeld => ({
    ...held,
    jobs: held.jobs.filter((job) => job.id !== id || held.newest.includes(job)),
  }),
} as const
