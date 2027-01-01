// Jobs by machine (information-architecture.md, Jobs): jobs down, newest first, machines across, each job's state in the
// column of the machine that took it.
import { ago } from '../../../client/time'
import { StateWord } from '../../../design/controls'
import type { GlobalJobView, JobCount, WorkerView } from '../../../shared/types/worker'
import { failureLine } from './failureWords'
import { JobActions, type JobsApi } from './JobActions'
import {
  exitWords,
  jobsByMachine,
  nextTryWords,
  numberOf,
  runStateOf,
  tookWords,
  whereforeWords,
} from './jobsView'
import { runTitleOf } from './jobTitle'

type JobsMatrixProps = {
  readonly jobs: ReadonlyArray<GlobalJobView>
  readonly machines: ReadonlyArray<WorkerView>
  readonly counts: ReadonlyArray<JobCount>
  readonly project: string | undefined
  readonly api: JobsApi
  /** Reads again what a press on the job `id` changed. */
  readonly onChanged: (id: string) => Promise<void>
  readonly now: Date
}

export const JobsMatrix = ({
  jobs,
  machines,
  counts,
  project,
  api,
  onChanged,
  now,
}: JobsMatrixProps) => {
  const { columns, columnOf } = jobsByMachine(jobs, machines, counts, project)
  return (
    // A region with a name takes focus, so a keyboard scrolls it when the machines outgrow the page.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section className="matrix-scroll" aria-label="Jobs by machine" tabIndex={0}>
      <table className="matrix">
        <thead>
          <tr>
            <th scope="col" className="matrix-job">
              Job
            </th>
            {columns.map((column) => (
              <th key={column.key} scope="col" className="matrix-machine">
                <span className="matrix-name">{column.name}</span>
                {column.now ? (
                  <span className="matrix-note quiet type-label tabular">
                    {column.now}
                    <br />
                    {numberOf(column.done ?? 0)} done
                  </span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const state = runStateOf(job.status)
            const took = tookWords(job, now)
            const place = columnOf(job)
            const nextTry = nextTryWords(job, now)
            return (
              <tr key={job.id}>
                <th scope="row" className="matrix-job">
                  <span className="job-title">{runTitleOf(job)}</span>
                  <span className="matrix-meta quiet type-label">
                    {[...whereforeWords(job), job.updatedAt && ago(job.updatedAt, now)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {exitWords(job) ? (
                    <span className="matrix-meta quiet type-label">{exitWords(job)}</span>
                  ) : null}
                  {nextTry ? <span className="matrix-meta type-label">{nextTry}</span> : null}
                  {(state === 'failed' || nextTry) && job.lastError ? (
                    <span
                      className={
                        job.resolvedAt ? 'matrix-reason quiet' : 'matrix-reason job-reason'
                      }
                    >
                      {failureLine(job.lastError)}
                    </span>
                  ) : null}
                  <JobActions job={job} api={api} onChanged={() => onChanged(job.id)} now={now} />
                </th>
                {columns.map((column) => (
                  <td key={column.key} data-taken={column.key === place ? state : undefined}>
                    {column.key === place ? (
                      <>
                        <StateWord state={state} />
                        {took ? <span className="matrix-took quiet tabular">{took}</span> : null}
                        {/* The column's name again, for a phone whose page scrolled it away. */}
                        <span className="matrix-where quiet" aria-hidden="true">
                          {column.name}
                        </span>
                      </>
                    ) : null}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
