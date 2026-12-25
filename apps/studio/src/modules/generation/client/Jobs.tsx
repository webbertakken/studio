// Jobs (information-architecture.md, Jobs): every run, newest first, filtered by state and project;
// each state a word with a shape; details disclosed per run; a failed run names its reason and
// offers Run again, a waiting one Cancel. Resolved failures show only when asked, with who resolved
// them, when and why.
import { useId, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { ago, useNow } from '../../../client/time'
import { Pill, type RunState, StateWord } from '../../../design/controls'
import { projectName } from '../../../shared/projectNames'
import { JobProgress } from '../../../shared/types/jobProgress'
import type { GlobalJobView, WorkerView } from '../../../shared/types/worker'
import type { GenerationApi } from './generationApi'

export type JobFilter = 'all' | RunState

const filters: ReadonlyArray<{ readonly id: JobFilter; readonly label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'done', label: 'Done' },
  { id: 'failed', label: 'Failed' },
]

/** A queue status as the run state people read (information-architecture.md, States). */
export const runStateOf = (status: GlobalJobView['status']): RunState => {
  if (status === 'claimed') return 'running'
  if (status === 'done') return 'done'
  if (status === 'failed') return 'failed'
  return 'waiting'
}

const kindWords: Record<string, string> = {
  image: 'Picture',
  edit: 'Edit',
  svg: 'Drawing',
  sound: 'Sound',
  music: 'Music',
  mesh: 'Model',
}

/** What a run is called: its prompt, else its kind; another member's private run is called that. */
export const runTitleOf = (job: Pick<GlobalJobView, 'prompt' | 'kind' | 'isPrivate'>): string =>
  job.isPrivate ? 'Private run' : job.prompt?.trim() || kindWords[job.kind] || job.kind

type JobsProps = {
  readonly jobs: ReadonlyArray<GlobalJobView>
  readonly machines: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  readonly api: Pick<GenerationApi, 'retry' | 'cancel'>
  readonly onChanged: () => Promise<void>
  readonly now?: Date
  /** Whether `jobs` holds resolved failures too (generation-queue.md, "Resolved failures"). */
  readonly showResolved: boolean
  readonly onShowResolved: (show: boolean) => void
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
  const resolved = resolutionLine(job, now)
  const meta = [
    projectName(job.gameId),
    job.model,
    machineName ? `on ${machineName}` : undefined,
    job.progress ? JobProgress.words(job.progress) : undefined,
    when ? ago(when, now) : undefined,
  ].filter(Boolean)
  return (
    <li className="job-row">
      <StateWord state={state} />
      <span className="row-text">
        <span className="job-title">{runTitleOf(job)}</span>
        <span className="quiet type-label">{meta.join(' · ')}</span>
        {state === 'failed' && job.lastError ? (
          <span className={resolved ? 'job-reason quiet' : 'job-reason'}>{job.lastError}</span>
        ) : null}
        {resolved ? <span className="quiet job-resolution">{resolved}</span> : null}
      </span>
      <span className="row-actions">
        {state === 'failed' ? (
          <Pill
            variant="secondary"
            disabled={busy}
            onClick={() => void act(() => api.retry(job.id))}
          >
            Run again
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
          {job.claimedBy ? (
            <>
              <dt>Machine</dt>
              <dd>{machineName ?? job.claimedBy}</dd>
            </>
          ) : null}
          {job.lastError && state !== 'failed' ? (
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

export const Jobs = ({
  jobs,
  machines,
  api,
  onChanged,
  now: givenNow,
  showResolved,
  onShowResolved,
}: JobsProps) => {
  const now = useNow(givenNow)
  const [filter, setFilter] = useState<JobFilter>('all')
  const [project, setProject] = useState('')
  const projectId = useId()
  const resolvedId = useId()
  const projects = [...new Set(jobs.map((job) => job.gameId))].toSorted()
  const names = new Map(machines.map((machine) => [machine.id, machine.machineName]))
  const shown = jobs.filter(
    (job) =>
      (filter === 'all' || runStateOf(job.status) === filter) &&
      (project === '' || job.gameId === project),
  )
  const count = (id: JobFilter) =>
    id === 'all' ? jobs.length : jobs.filter((job) => runStateOf(job.status) === id).length
  return (
    <div className="jobs">
      <div className="toolbar">
        <div className="segmented" role="radiogroup" aria-label="State">
          {filters.map((each) => (
            <label key={each.id} className="segment">
              <input
                type="radio"
                name="job-state"
                value={each.id}
                checked={filter === each.id}
                onChange={() => setFilter(each.id)}
              />
              <span>
                {each.label} <span className="quiet tabular segment-count">{count(each.id)}</span>
              </span>
            </label>
          ))}
        </div>
        {projects.length > 1 ? (
          <>
            <label className="visually-hidden" htmlFor={projectId}>
              Project
            </label>
            <select
              id={projectId}
              className="field"
              value={project}
              onChange={(event) => setProject(event.target.value)}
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
            className="jobs-resolved-switch"
            type="checkbox"
            role="switch"
            aria-checked={showResolved}
            checked={showResolved}
            onChange={(event) => onShowResolved(event.target.checked)}
          />
          <label htmlFor={resolvedId}>Show resolved failures</label>
        </span>
      </div>
      {jobs.length === 0 ? (
        <p className="empty-line">No runs yet. Everything the team makes runs here.</p>
      ) : shown.length === 0 ? (
        <p className="empty-line">No runs match. Show all of them to see the rest.</p>
      ) : (
        <ul className="rows" aria-label="Runs">
          {shown.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              machineName={job.claimedBy ? names.get(job.claimedBy) : undefined}
              api={api}
              onChanged={onChanged}
              now={now}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
