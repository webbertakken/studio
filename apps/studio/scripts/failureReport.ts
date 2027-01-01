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
  /** The version the machine runs now, which may be newer than the one that failed. */
  readonly agentVersion: string | null
  /** What the machine logged at its first update check after the failure. */
  readonly nextUpdateCheck: string | null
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

/** The jobs of a model that were done after it last failed: with many of them, its cause is most likely mended. */
export type DoneSince = { readonly count: number; readonly latest: string | null }

/** What the database tells beside the failures themselves. */
export type Beside = {
  readonly logOf: (jobId: string) => readonly string[]
  readonly doneSince: (group: FailureGroup) => DoneSince
}

/** A cause without what differs from one run to the next, so the same fault reads the same. */
export const causeOf = (error: string | null): string =>
  (error ?? 'no reason given')
    .replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<id>')
    .replaceAll(/\d+(?:\.\d+)?/gu, '<n>')
    .trim()

/** An update check names the version it runs before any other, so the first one after a failure names what failed. */
const versionThatFailed = (nextUpdateCheck: string | null): string | null =>
  /^(?:up to date at|update(?: available)?) (\d+\.\d+\.\d+\S*)/u.exec(nextUpdateCheck ?? '')?.[1] ??
  null

/** The machine a job failed on, with the version that failed and the one it runs now. */
export const machineOf = ({ machineName, agentVersion, nextUpdateCheck }: FailedJob): string => {
  if (machineName === null) return 'no machine'
  if (agentVersion === null) return `${machineName} (unknown version)`
  const failed = versionThatFailed(nextUpdateCheck)
  if (failed === null) return `${machineName} (now ${agentVersion})`
  if (failed === agentVersion) return `${machineName} (${agentVersion})`
  return `${machineName} (failed on ${failed}, now ${agentVersion})`
}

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
        machines: [...new Set(newest.map(machineOf))],
        jobs: newest,
        waiting: newest.filter((job) => job.status === 'queued').length,
        latest: newest[0]?.updatedAt ?? '',
      }
    })
    .toSorted((a, b) => b.latest.localeCompare(a.latest))

const jobs = (count: number): string => `${count} job${count === 1 ? '' : 's'}`

const sinceLine = ({ count, latest }: DoneSince): string =>
  latest === null
    ? 'no job of this model done'
    : `${jobs(count)} of this model done, the latest ${latest}`

export const reportLines = (
  groups: readonly FailureGroup[],
  { logOf, doneSince }: Beside,
): string[] =>
  groups.length === 0
    ? ['No open failures.']
    : groups.flatMap((group, index) => {
        const [newest] = group.jobs
        return [
          `${index + 1}. ${group.model} (${group.kind}): ${jobs(group.jobs.length)}, ${group.waiting} tried again by the studio, latest ${group.latest}`,
          `   machines  ${group.machines.join(', ')}`,
          `   job       ${newest?.id ?? '-'} of ${newest?.gameId ?? '-'}, ${newest?.attempts ?? 0} attempts`,
          `   since     ${sinceLine(doneSince(group))}`,
          `   cause     ${group.cause.replaceAll('\n', '\n             ')}`,
          ...(newest ? logOf(newest.id).map((line) => `   log       ${line}`) : []),
        ]
      })
