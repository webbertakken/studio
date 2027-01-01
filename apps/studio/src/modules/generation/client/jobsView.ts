// What Jobs shows (information-architecture.md, Jobs): the filter its address holds, the whole queue's counts, and the
// matrix of jobs by machine.
import { z } from 'zod'
import { instantOf } from '../../../client/time'
import type { RunState } from '../../../design/controls'
import { projectName } from '../../../shared/projectNames'
import { LENT_PROJECT } from '../../../shared/types/lentRun'
import type {
  GlobalJobView,
  JobCount,
  JobQueueStatus,
  WorkerView,
} from '../../../shared/types/worker'
import { JOBS_PER_READ } from './jobsHeld'

const RUN_STATES = ['running', 'waiting', 'done', 'failed'] as const satisfies readonly RunState[]

const JOBS_VIEWS = ['machines', 'list'] as const
export type JobsView = (typeof JOBS_VIEWS)[number]

/** The view of an address that names none. */
export const USUAL_VIEW: JobsView = 'machines'

/** What the address says of Jobs; anything absent is its default: every job, by machine, from the newest. */
export const jobsSearch = z.object({
  state: z.enum(RUN_STATES).optional(),
  project: z.string().max(200).optional(),
  resolved: z.boolean().optional(),
  view: z.enum(JOBS_VIEWS).optional(),
})

export type JobsSearch = z.infer<typeof jobsSearch>

/** A queue status as the run state people read (information-architecture.md, States). */
export const runStateOf = (status: JobQueueStatus): RunState => {
  if (status === 'claimed') return 'running'
  if (status === 'done') return 'done'
  if (status === 'failed') return 'failed'
  return 'waiting'
}

/** The queue statuses each run state stands for. */
const statusesOf: Record<RunState, ReadonlyArray<JobQueueStatus>> = {
  running: ['claimed'],
  waiting: ['pending', 'queued'],
  done: ['done'],
  failed: ['failed'],
}

/** The query `GET /jobs/all` takes for the jobs after the first `offset` of what the address asks. */
export const jobsQuery = ({ state, project, resolved }: JobsSearch, offset = 0): string => {
  const query = new URLSearchParams({ lent: 'include', limit: String(JOBS_PER_READ) })
  if (offset > 0) query.set('offset', String(offset))
  if (state) query.set('status', statusesOf[state].join(','))
  if (project) query.set('project', project)
  if (resolved) query.set('resolved', 'include')
  return `?${query.toString()}`
}

/** How many jobs the queue holds in a state, for a project; without either, all of them. */
export const countOf = (
  counts: ReadonlyArray<JobCount>,
  { state, project }: Pick<JobsSearch, 'state' | 'project'>,
): number =>
  counts
    .filter(
      (each) =>
        (state === undefined || runStateOf(each.status) === state) &&
        (project === undefined || each.gameId === project),
    )
    .reduce((total, each) => total + each.jobs, 0)

const numberWords = new Intl.NumberFormat('en-GB')

/** A count as people read it: 20,015. */
export const numberOf = (count: number): string => numberWords.format(count)

/** The machine that took a job, and still counts as its machine: none for one that waits or never ran. */
export const machineOf = (
  job: Pick<GlobalJobView, 'claimedBy' | 'lastWorkerId' | 'status' | 'attempts' | 'retryAt'>,
): string | null =>
  job.claimedBy ??
  ((job.status === 'failed' || job.retryAt !== null) && job.attempts > 0 ? job.lastWorkerId : null)

/** What a run is for, and with what: its project, or the machine it is lent to, and its model or repository. */
export const whereforeWords = (
  job: Pick<GlobalJobView, 'gameId' | 'model' | 'lent'>,
): ReadonlyArray<string> =>
  [job.lent ? `Lent to ${job.lent.to}` : projectName(job.gameId), job.model].filter(
    (words) => words !== null,
  )

/** What a lent run came to, when that is not simply its end; its tests found something, as a rule. */
export const exitWords = ({ lent }: Pick<GlobalJobView, 'lent'>): string | undefined =>
  lent?.exitCode ? `Ended with exit code ${lent.exitCode}` : undefined

const spanWords = (milliseconds: number): string => {
  const seconds = Math.max(1, Math.round(milliseconds / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60)
    return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60} s`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** How long a job took, or has run so far; nothing for one whose start is unknown. */
export const tookWords = (
  job: Pick<GlobalJobView, 'status' | 'startedAt' | 'completedAt'>,
  now: Date,
): string | undefined => {
  if (job.startedAt === null) return undefined
  const end = job.status === 'claimed' ? now : job.completedAt && instantOf(job.completedAt)
  return end ? spanWords(end.getTime() - instantOf(job.startedAt).getTime()) : undefined
}

/** When a job that ran out of attempts is tried again, in words; nothing for any other job. */
export const nextTryWords = (
  job: Pick<GlobalJobView, 'retryAt' | 'status'>,
  now: Date,
): string | undefined => {
  if (job.retryAt === null || runStateOf(job.status) !== 'waiting') return undefined
  const wait = instantOf(job.retryAt).getTime() - now.getTime()
  if (wait <= 0) return 'Tries again as soon as a machine is free'
  const minutes = Math.ceil(wait / 60_000)
  return `Tries again in ${minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`}`
}

export type MachineColumn = {
  readonly key: string
  readonly name: string
  /** What the machine does now; none for the columns that are no machine. */
  readonly now?: string
  /** Jobs it finished, of every job the filter counts. */
  readonly done?: number
}

const REMOVED = 'removed'
const NO_MACHINE = 'none'

type Machine = Pick<WorkerView, 'id' | 'machineName' | 'status' | 'paused' | 'currentJobId'>

const nowOf = (machine: Machine, counts: ReadonlyArray<JobCount>): string => {
  if (machine.status === 'offline') return 'Offline'
  if (machine.currentJobId) return 'Running'
  const its = counts.filter((each) => each.lastWorkerId === machine.id)
  const lent = countOf(its, { state: 'running', project: LENT_PROJECT })
  if (lent > 0) return lent === 1 ? 'Running a lent run' : `Running ${lent} lent runs`
  if (machine.paused) return 'Paused'
  return machine.status === 'disabled' ? 'Not sharing' : 'Ready'
}

/**
 * Jobs down, machines across: a column for each machine that is there or has a job on the page, the one that finished
 * most first, and the column each job stands in. Jobs of a removed machine, and jobs no machine took, get a column of
 * their own when the page has any.
 */
export const jobsByMachine = (
  jobs: ReadonlyArray<GlobalJobView>,
  machines: ReadonlyArray<Machine>,
  counts: ReadonlyArray<JobCount>,
  project: string | undefined,
): { columns: ReadonlyArray<MachineColumn>; columnOf: (job: GlobalJobView) => string } => {
  const known = new Set(machines.map((machine) => machine.id))
  const columnOf = (job: GlobalJobView): string => {
    const machine = machineOf(job)
    if (machine === null) return NO_MACHINE
    return known.has(machine) ? machine : REMOVED
  }
  const used = new Set(jobs.map(columnOf))
  const doneBy = (id: string): number =>
    countOf(
      counts.filter((each) => each.lastWorkerId === id),
      { state: 'done', ...(project === undefined ? {} : { project }) },
    )
  const columns: MachineColumn[] = machines
    .filter((machine) => machine.status !== 'offline' || used.has(machine.id))
    .map((machine) => ({
      key: machine.id,
      name: machine.machineName,
      now: nowOf(machine, counts),
      done: doneBy(machine.id),
    }))
    .toSorted((a, b) => b.done - a.done || a.name.localeCompare(b.name))
  if (used.has(REMOVED)) columns.push({ key: REMOVED, name: 'Removed machine' })
  if (used.has(NO_MACHINE)) columns.push({ key: NO_MACHINE, name: 'No machine' })
  return { columns, columnOf }
}
