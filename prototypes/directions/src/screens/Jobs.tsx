import { ChevronDown } from 'lucide-react'

import { runs } from '../data'
import { useOption } from '../options'
import { Button, PersonName, RunReason, SectionHeading, StateWord } from '../parts'
import { BookingSheet, rankedRuns, RunsBoard } from './shared'

const JobList = () => (
  <ul className="job-list" aria-label="Runs, newest first">
    {runs.map((run) => (
      <li key={run.id} className="job" data-state={run.state}>
        <div className="job-main">
          <StateWord state={run.state} />
          <p className="job-what">{run.what}</p>
          <p className="job-meta">
            <PersonName who={run.who} viaAgent={run.viaAgent} /> · {run.model} · {run.machine} · {run.when} · {run.cost}
          </p>
          {run.batch ? (
            <div className="batch" aria-label={`${run.batch.done} done, ${run.batch.running} running, ${run.batch.waiting} waiting`}>
              <span className="batch-done" style={{ flexGrow: run.batch.done }} />
              <span className="batch-running" style={{ flexGrow: run.batch.running }} />
              <span className="batch-waiting" style={{ flexGrow: run.batch.waiting }} />
            </div>
          ) : null}
          <RunReason run={run} />
        </div>
        <div className="job-end">
          <span className="job-detail">{run.detail}</span>
          {run.recovery ? <Button variant="primary">{run.recovery}</Button> : null}
          <button type="button" className="icon-button" aria-label="Show details" aria-expanded="false">
            <ChevronDown aria-hidden="true" />
          </button>
        </div>
      </li>
    ))}
  </ul>
)

export const Jobs = () => {
  const option = useOption()
  return (
    <div className="jobs">
      <div className="jobs-tools">
        <div className="segmented" role="group" aria-label="Whose runs">
          <button type="button" className="segment" aria-pressed="true">
            Everyone
          </button>
          <button type="button" className="segment" aria-pressed="false">
            Mine
          </button>
        </div>
        <div className="chips" role="group" aria-label="State">
          {['All states', 'Running', 'Waiting', 'Failed', 'Done'].map((state) => (
            <button key={state} type="button" className="chip" aria-pressed={state === 'All states'}>
              {state}
            </button>
          ))}
        </div>
      </div>
      {option === 'b' ? (
        <section aria-labelledby="h-sheet">
          <SectionHeading id="h-sheet">Who each machine served</SectionHeading>
          <BookingSheet />
        </section>
      ) : null}
      {option === 'c' ? <RunsBoard rows={rankedRuns()} caption="All runs, changes first" /> : <JobList />}
    </div>
  )
}
