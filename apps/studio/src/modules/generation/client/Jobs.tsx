import { startTransition, useId, useOptimistic, useState } from 'react'
import type { ApiResult } from '../../../client/api'
// Jobs (information-architecture.md, Jobs): every run of the queue, newest first, a page at a time, as a list or by
// machine; filtered by state and project, each counted over the whole queue; each state a word with a shape; details
// disclosed per run; a failed run names its reason and offers Run again, a waiting one Cancel. Resolved failures show
// only when asked, with who resolved them, when and why.
import { inView } from '../../../client/inView'
import { ago, useNow } from '../../../client/time'
import { Pill, type RunState, StateWord } from '../../../design/controls'
import { projectName } from '../../../shared/projectNames'
import { JobProgress } from '../../../shared/types/jobProgress'
import type { GlobalJobView, JobCount, WorkerView } from '../../../shared/types/worker'
import type { GenerationApi } from './generationApi'
import { JobsMatrix } from './JobsMatrix'
import {
  countOf,
  JOBS_PER_PAGE,
  type JobsSearch,
  machineOf,
  nextTryWords,
  numberOf,
  runStateOf,
} from './jobsView'
import { runTitleOf } from './jobTitle'

const states: ReadonlyArray<{ readonly id: RunState | undefined; readonly label: string }> = [
  { id: undefined, label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'done', label: 'Done' },
  { id: 'failed', label: 'Failed' },
]

const views: ReadonlyArray<{ readonly id: JobsSearch['view']; readonly label: string }> = [
  { id: undefined, label: 'List' },
  { id: 'machines', label: 'By machine' },
]

type JobsProps = {
  /** The page of jobs the address asks for. */
  readonly jobs: ReadonlyArray<GlobalJobView>
  /** The whole queue, counted. */
  readonly counts: ReadonlyArray<JobCount>
  readonly machines: ReadonlyArray<WorkerView>
  readonly api: Pick<GenerationApi, 'retry' | 'cancel'>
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

const mayCancel = (job: GlobalJobView): boolean =>
  !job.isPrivate && (job.status === 'pending' || job.status === 'queued')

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
        <span className={resolved ? 'job-reason quiet' : 'job-reason'}>{job.lastError}</span>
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
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const state = runStateOf(job.status)
  const act = async (call: () => Promise<ApiResult<unknown>>) => {
    setBusy(true)
    const result = await call()
    setBusy(false)
    setRefusal(result.ok ? undefined : result.error.error)
    if (result.ok) await onChanged()
  }
  const when = job.updatedAt ?? job.completedAt ?? job.startedAt ?? job.claimedAt
  const nextTry = nextTryWords(job, now)
  const meta = [
    projectName(job.gameId),
    job.model,
    machineName ? `on ${machineName}` : undefined,
    job.progress ? JobProgress.words(job.progress) : undefined,
    when ? ago(when, now) : undefined,
  ].filter(Boolean)
  return (
    <li className="job-row" {...inView('Job', job.id)}>
      <StateWord state={state} />
      <span className="row-text">
        <span className="job-title">{runTitleOf(job)}</span>
        <span className="quiet type-label">{meta.join(' · ')}</span>
        <JobOutcome job={job} now={now} />
      </span>
      <span className="row-actions">
        {state === 'failed' || (nextTry && !job.isPrivate) ? (
          <Pill
            variant="secondary"
            disabled={busy}
            onClick={() => void act(() => api.retry(job.id))}
          >
            {nextTry ? 'Try now' : 'Run again'}
          </Pill>
        ) : null}
        {mayCancel(job) ? (
          <Pill variant="quiet" disabled={busy} onClick={() => void act(() => api.cancel(job.id))}>
            Cancel
          </Pill>
        ) : null}
      </span>
      <details className="job-details">
        <summary className="text-link">Details</summary>
        <dl className="facts">
          <RunId job={job} />
          <dt>Kind</dt>
          <dd>{job.kind}</dd>
          <dt>Memory</dt>
          <dd>{job.vramGbEstimate > 0 ? `${job.vramGbEstimate} GB` : 'Any machine'}</dd>
          <dt>Attempts</dt>
          <dd>{job.attempts}</dd>
          {machineOf(job) ? (
            <>
              <dt>Machine</dt>
              <dd>{machineName ?? machineOf(job)}</dd>
            </>
          ) : null}
          {job.lastError && state !== 'failed' && !nextTry ? (
            <>
              <dt>Last error</dt>
              <dd>{job.lastError}</dd>
            </>
          ) : null}
        </dl>
      </details>
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

/** One choice of a few, as radios in a pill well. */
const Segmented = <Id extends string | undefined>({
  label,
  name,
  options,
  chosen,
  onChoose,
}: {
  label: string
  name: string
  options: ReadonlyArray<{ readonly id: Id; readonly label: string; readonly count?: number }>
  chosen: Id
  onChoose: (id: Id) => void
}) => (
  <div className="segmented" role="radiogroup" aria-label={label}>
    {options.map((option) => (
      <label key={option.label} className="segment">
        <input
          type="radio"
          name={name}
          value={option.id ?? ''}
          checked={chosen === option.id}
          onChange={() => onChoose(option.id)}
        />
        <span>
          {option.label}
          {option.count === undefined ? null : (
            <>
              {' '}
              <span className="quiet tabular segment-count">{numberOf(option.count)}</span>
            </>
          )}
        </span>
      </label>
    ))}
  </div>
)

/** One page on. At the end it does nothing; turned off, it would drop the focus of whoever walked there by keyboard. */
const Step = ({
  to,
  onPage,
  children,
}: {
  to: number | null
  onPage: (page: number) => void
  children: string
}) => (
  <Pill
    aria-disabled={to === null || undefined}
    onClick={to === null ? undefined : () => onPage(to)}
  >
    {children}
  </Pill>
)

/** Where this page stands in all the jobs the filter counts, and the way to newer and older ones. */
const Pages = ({
  page,
  shown,
  total,
  onPage,
}: {
  page: number
  shown: number
  total: number
  onPage: (page: number) => void
}) => {
  const before = (page - 1) * JOBS_PER_PAGE
  return (
    <nav className="jobs-pages" aria-label="Pages of jobs">
      <span className="quiet tabular">
        {shown === 0
          ? `${numberOf(total)} jobs`
          : `${numberOf(before + 1)} to ${numberOf(before + shown)} of ${numberOf(total)} jobs`}
      </span>
      {total > JOBS_PER_PAGE || page > 1 ? (
        <span className="row-actions">
          <Step to={page > 1 ? page - 1 : null} onPage={onPage}>
            Newer
          </Step>
          <Step to={before + shown < total ? page + 1 : null} onPage={onPage}>
            Older
          </Step>
        </span>
      ) : null}
    </nav>
  )
}

export const Jobs = ({
  jobs,
  counts,
  machines,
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
  const { state, project, page = 1 } = search
  const { view } = asked
  const showResolved = asked.resolved === true
  const projects = [...new Set(counts.map((each) => each.gameId))].toSorted()
  const names = new Map(machines.map((machine) => [machine.id, machine.machineName]))
  /** Another filter starts from its newest jobs. */
  const refilter = (change: JobsSearch) => ask({ ...asked, page: undefined, ...change })
  const total = countOf(counts, { state, project })
  return (
    <div className="jobs" data-view={view ?? 'list'}>
      <div className="toolbar">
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
        <Segmented
          label="View"
          name="job-view"
          options={views}
          chosen={view}
          onChoose={(id) => ask({ ...asked, view: id })}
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
      </div>
      {countOf(counts, {}) === 0 ? (
        <p className="empty-line">No runs yet. Everything the team makes runs here.</p>
      ) : jobs.length === 0 ? (
        <p className="empty-line">No runs match. Show all of them to see the rest.</p>
      ) : view === 'machines' ? (
        <JobsMatrix jobs={jobs} machines={machines} counts={counts} project={project} now={now} />
      ) : (
        <ul className="rows" aria-label="Runs">
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              machineName={names.get(machineOf(job) ?? '')}
              api={api}
              onChanged={onChanged}
              now={now}
            />
          ))}
        </ul>
      )}
      {total > 0 ? (
        <Pages
          page={page}
          shown={jobs.length}
          total={total}
          onPage={(next) => {
            ask({ ...asked, page: next > 1 ? next : undefined })
            window.scrollTo({ top: 0 })
          }}
        />
      ) : null}
    </div>
  )
}
