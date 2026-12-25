/**
 * The queue's open failures by cause (docs/instructions/mending-failures.md): what fails, on which machines, how often,
 * and whether the studio still tries again. It never holds a job's words.
 */

export type FailedJob = {
  readonly id: string
  readonly gameId: string
  readonly kind: string
  readonly model: string | null
  readonly status: string
  readonly attempts: number
  readonly lastError: string | null
  readonly updatedAt: string
  readonly machineName: string | null
  readonly agentVersion: string | null
}

export type FailureGroup = {
  readonly cause: string
  readonly kind: string
  readonly model: string
  readonly machines: readonly string[]
  readonly jobs: readonly FailedJob[]
  /** Jobs the studio tries again by itself. */
  readonly waiting: number
  readonly latest: string
}

/** A cause without what differs from one run to the next, so the same fault reads the same. */
export const causeOf = (error: string | null): string =>
  (error ?? 'no reason given')
    .replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<id>')
    .replaceAll(/\d+(?:\.\d+)?/gu, '<n>')
    .trim()

/** The failures as groups of one cause, kind and model, the latest first. */
export const groupFailures = (jobs: readonly FailedJob[]): FailureGroup[] =>
  [
    ...Map.groupBy(jobs, (job) =>
      JSON.stringify([causeOf(job.lastError), job.kind, job.model]),
    ).values(),
  ]
    .map((group): FailureGroup => {
      const newest = group.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return {
        cause: newest[0]?.lastError ?? 'no reason given',
        kind: newest[0]?.kind ?? '-',
        model: newest[0]?.model ?? '-',
        machines: [
          ...new Set(
            newest.map((job) =>
              job.machineName === null
                ? 'no machine'
                : `${job.machineName} (${job.agentVersion ?? 'unknown version'})`,
            ),
          ),
        ],
        jobs: newest,
        waiting: newest.filter((job) => job.status === 'queued').length,
        latest: newest[0]?.updatedAt ?? '',
      }
    })
    .toSorted((a, b) => b.latest.localeCompare(a.latest))

const jobs = (count: number): string => `${count} job${count === 1 ? '' : 's'}`

export const reportLines = (
  groups: readonly FailureGroup[],
  logOf: (jobId: string) => readonly string[],
): string[] =>
  groups.length === 0
    ? ['No open failures.']
    : groups.flatMap((group, index) => {
        const [newest] = group.jobs
        return [
          `${index + 1}. ${group.model} (${group.kind}): ${jobs(group.jobs.length)}, ${group.waiting} tried again by the studio, latest ${group.latest}`,
          `   machines  ${group.machines.join(', ')}`,
          `   job       ${newest?.id ?? '-'} of ${newest?.gameId ?? '-'}, ${newest?.attempts ?? 0} attempts`,
          `   cause     ${group.cause.replaceAll('\n', '\n             ')}`,
          ...(newest ? logOf(newest.id).map((line) => `   log       ${line}`) : []),
        ]
      })
