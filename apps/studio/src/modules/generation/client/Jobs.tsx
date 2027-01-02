import { startTransition, useId, useOptimistic } from 'react'
// Jobs (information-architecture.md, Jobs): the last hour by machine (JobsBoard), or every run as a list, newest first, more
// of them as the page is scrolled; filtered by state and project, each counted over the whole queue; each state a word with a
// shape; details disclosed per run; a failed run names its reason and offers Run again, a waiting one Cancel. Resolved
// failures show only when asked, with who resolved them, when and why.
import { inView } from '../../../client/inView'
import { ago, useNow } from '../../../client/time'
import { type RunState, StateWord } from '../../../design/controls'
import { Segmented } from '../../../design/Segmented'
import { ShowMore } from '../../../design/ShowMore'
import { projectName } from '../../../shared/projectNames'
import { JobProgress } from '../../../shared/types/jobProgress'
import type { JobsBoardView } from '../../../shared/types/jobsBoard'
import type { GlobalJobView, JobCount, WorkerView } from '../../../shared/types/worker'
import { failureLine } from './failureWords'
import { JobActions, type JobsApi } from './JobActions'
import { BoardSummary, JobsBoard } from './JobsBoard'
import {
  countOf,
  exitWords,
  type JobsSearch,
  type JobsView,
  machineOf,
  nextTryWords,
  runStateOf,
  viewOf,
  whereforeWords,
} from './jobsView'
import { runTitleOf } from './jobTitle'
import { type ReadOlderJobs, useOlderJobs } from './useOlderJobs'

const states: ReadonlyArray<{ readonly id: RunState | undefined; readonly label: string }> = [
  { id: undefined, label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'done', label: 'Done' },
  { id: 'failed', label: 'Failed' },
]

const views: ReadonlyArray<{ readonly id: JobsView; readonly label: string }> = [
  { id: 'machines', label: 'By machine' },
  { id: 'list', label: 'List' },
]

type JobsProps = {
  /** What the machines ran in the last hour; null for the list. */
  readonly board: JobsBoardView | null
  /** The newest jobs the address asks for. */
  readonly jobs: ReadonlyArray<GlobalJobView>
  /** The whole queue, counted. */
  readonly counts: ReadonlyArray<JobCount>
  readonly machines: ReadonlyArray<WorkerView>
  readonly readOlder: ReadOlderJobs
  readonly api: JobsApi
  readonly onChanged: () => Promise<void>
  readonly now?: Date
  readonly search: JobsSearch
  /** Puts another search in the address; settles once its jobs are here. */
  readonly onSearch: (search: JobsSearch) => Promise<void>
}

/** Who resolved a failure, when and why, as one line. */
const resolutionLine = (job: GlobalJobView, now: Date): string | undefined =>
  job.resolvedAt
    ? `Resolved by ${job.resolvedBy ?? 'someone'} ${ago(job.resolvedAt, now)}: ${job.resolution ?? ''}`
    : undefined

/** The id a run goes by, to look it up with; another member's private run has none to tell. */
const RunId = ({ job }: { job: GlobalJobView }) =>
  job.isPrivate ? null : (
    <>
      <dt>Run</dt>
      <dd className="tabular">{job.id}</dd>
    </>
  )

/** Why a run failed, when it is tried again, and who resolved it. */
const JobOutcome = ({ job, now }: { job: GlobalJobView; now: Date }) => {
  const resolved = resolutionLine(job, now)
  const nextTry = nextTryWords(job, now)
  return (
    <>
      {nextTry ? <span>{nextTry}</span> : null}
      {(job.status === 'failed' || nextTry) && job.lastError ? (
        <span className={resolved ? 'job-reason quiet' : 'job-reason'}>
          {failureLine(job.lastError)}
        </span>
      ) : null}
      {resolved ? <span className="quiet job-resolution">{resolved}</span> : null}
    </>
  )
}

const JobRow = ({
  job,
  machineName,
  api,
  onChanged,
  now,
}: {
  job: GlobalJobView
  machineName: string | undefined
  now: Date
} & Pick<JobsProps, 'api' | 'onChanged'>) => {
  const state = runStateOf(job.status)
  const when = job.updatedAt ?? job.completedAt ?? job.startedAt ?? job.claimedAt
  const meta = [
    ...whereforeWords(job),
    machineName ? `on ${machineName}` : undefined,
    job.progress ? JobProgress.words(job.progress) : undefined,
    when ? ago(when, now) : undefined,
    exitWords(job),
  ].filter(Boolean)
  return (
    <li className="job-row" {...inView('Job', job.id)}>
      <StateWord state={state} />
      <span className="row-text">
        <span className="job-title">{runTitleOf(job)}</span>
        <span className="quiet type-label">{meta.join(' · ')}</span>
        <JobOutcome job={job} now={now} />
      </span>
      <JobActions job={job} api={api} onChanged={onChanged} now={now} />
      <details className="job-details">
        <summary className="text-link">Details</summary>
        <dl className="facts">
          <RunId job={job} />
          <dt>Kind</dt>
          <dd>{job.kind}</dd>
          {job.lent ? null : (
            <>
              <dt>Memory</dt>
              <dd>{job.vramGbEstimate > 0 ? `${job.vramGbEstimate} GB` : 'Any machine'}</dd>
              <dt>Attempts</dt>
              <dd>{job.attempts}</dd>
            </>
          )}
          {machineOf(job) ? (
            <>
              <dt>Machine</dt>
              <dd>{machineName ?? machineOf(job)}</dd>
            </>
          ) : null}
          {job.lastError ? (
            <>
              <dt>Last error</dt>
              <dd>{job.lastError}</dd>
            </>
          ) : null}
        </dl>
      </details>
    </li>
  )
}

/** The list, which grows as the page is scrolled. */
const JobsShown = ({
  jobs: newest,
  counts,
  machines,
  state,
  project,
  readOlder,
  api,
  onChanged,
  now,
}: Pick<JobsProps, 'jobs' | 'counts' | 'machines' | 'readOlder' | 'api' | 'onChanged'> & {
  state: JobsSearch['state']
  project: string | undefined
  now: Date
}) => {
  const { jobs: held, ended, reading, unread, showMore, forget } = useOlderJobs(newest, readOlder)
  // The oldest that wait are taken first, so what the count no longer holds left from the end.
  const jobs = held.slice(0, Math.max(newest.length, countOf(counts, { state, project })))
  const names = new Map(machines.map((machine) => [machine.id, machine.machineName]))
  const settled = async (id: string) => {
    forget(id)
    await onChanged()
  }
  return (
    <>
      <ul className="rows" aria-label="Runs">
        {jobs.map((job) => (
          <JobRow
            key={job.id}
            job={job}
            machineName={names.get(machineOf(job) ?? '')}
            api={api}
            onChanged={() => settled(job.id)}
            now={now}
          />
        ))}
      </ul>
      {ended ? null : (
        <ShowMore
          reading={reading}
          unread={unread}
          growsFrom={held.length}
          onMore={() => void showMore()}
        />
      )}
    </>
  )
}

export const Jobs = ({
  board,
  jobs,
  counts,
  machines,
  readOlder,
  api,
  onChanged,
  now: givenNow,
  search,
  onSearch,
}: JobsProps) => {
  const now = useNow(givenNow)
  const projectId = useId()
  const resolvedId = useId()
  /** What was pressed, shown on the controls at once; the jobs follow when they are read. */
  const [asked, setAsked] = useOptimistic(search)
  const ask = (next: JobsSearch) =>
    startTransition(async () => {
      setAsked(next)
      await onSearch(next)
    })
  const { state, project, resolved } = search
  const showResolved = asked.resolved === true
  const projects = [...new Set(counts.map((each) => each.gameId))].toSorted()
  const refilter = (change: JobsSearch) => ask({ ...asked, ...change, view: 'list' })
  return (
    <div className="jobs" data-view={board ? 'machines' : 'list'}>
      <div className="toolbar">
        {board ? (
          <BoardSummary board={board} machines={machines} />
        ) : (
          <>
            <Segmented
              label="State"
              name="job-state"
              options={states.map((each) => ({
                ...each,
                count: countOf(counts, { state: each.id, project }),
              }))}
              chosen={asked.state}
              onChoose={(id) => refilter({ state: id })}
            />
            {projects.length > 1 || project !== undefined ? (
              <>
                <label className="visually-hidden" htmlFor={projectId}>
                  Project
                </label>
                <select
                  id={projectId}
                  className="field"
                  value={asked.project ?? ''}
                  onChange={(event) => refilter({ project: event.target.value || undefined })}
                >
                  <option value="">Every project</option>
                  {projects.map((each) => (
                    <option key={each} value={each}>
                      {projectName(each)}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <span className="jobs-resolved">
              <input
                id={resolvedId}
                className="switch"
                type="checkbox"
                role="switch"
                aria-checked={showResolved}
                checked={showResolved}
                onChange={(event) =>
                  // Resolved failures are older than the newest runs as a rule: Failed is where they show.
                  refilter(
                    event.target.checked
                      ? { resolved: true, state: 'failed' }
                      : { resolved: undefined },
                  )
                }
              />
              <label htmlFor={resolvedId}>Show resolved failures</label>
            </span>
          </>
        )}
        {/* One place for both views, so that a press keeps the focus as the page changes under it. */}
        <div className="jobs-view">
          <Segmented
            label="View"
            name="job-view"
            options={views}
            chosen={viewOf(asked)}
            // The board shows every run, so the filters stay behind.
            onChoose={(id) => ask(id === 'list' ? { view: 'list' } : {})}
          />
        </div>
      </div>
      {board ? (
        <JobsBoard board={board} machines={machines} />
      ) : countOf(counts, {}) === 0 ? (
        <p className="empty-line">No runs yet. Everything the team makes runs here.</p>
      ) : jobs.length === 0 ? (
        <p className="empty-line">No runs match. Show all of them to see the rest.</p>
      ) : (
        <JobsShown
          key={JSON.stringify([state, project, resolved])}
          jobs={jobs}
          counts={counts}
          machines={machines}
          state={state}
          project={project}
          readOlder={readOlder}
          api={api}
          onChanged={onChanged}
          now={now}
        />
      )}
    </div>
  )
}
