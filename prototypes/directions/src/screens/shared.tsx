import { ArrowRight, CheckCheck, Gauge, RotateCcw, Server } from 'lucide-react'

import { approvals, machines, people, type PersonId, reviewQueues, reviewWaitingTotal, type Run, runs, spend, threads } from '../data'
import { href, useOption } from '../options'
import { Art, Button, Eta, PersonName, RunReason, StateWord } from '../parts'

export const failedRun = runs.find((run) => run.state === 'failed')
export const landedRun = runs.find((run) => run.state === 'landed')
const spendNear = spend.find((entry) => entry.state === 'near')

export const NeedsYou = ({ compact }: { compact?: boolean }) => {
  const option = useOption()
  return (
    <ul className={`needs-list${compact ? ' needs-list-compact' : ''}`} aria-label="Needs you">
      {failedRun ? (
        <li className="needs-row" data-tone="danger">
          <div className="needs-text">
            <p className="needs-title">Your run failed: {failedRun.what}</p>
            <RunReason run={failedRun} />
          </div>
          <Button variant="primary" icon={RotateCcw}>
            {failedRun.recovery}
          </Button>
        </li>
      ) : null}
      {landedRun?.art ? (
        <li className="needs-row" data-tone="new">
          <Art name={landedRun.art} alt="" className="needs-thumb" />
          <div className="needs-text">
            <p className="needs-title">{landedRun.what}</p>
            <p className="needs-detail">Landed {landedRun.when} · {landedRun.model}</p>
          </div>
          <Button>Open</Button>
        </li>
      ) : null}
      <li className="needs-row">
        <span className="needs-count" aria-hidden="true">
          {reviewWaitingTotal}
        </span>
        <div className="needs-text">
          <p className="needs-title">{reviewWaitingTotal} waiting for review</p>
          <p className="needs-detail">
            {reviewQueues.map((queue, index) => (
              <span key={queue.id}>
                {queue.waiting} {queue.name.startsWith('Minis') ? queue.name : queue.name.toLowerCase()}
                {index < reviewQueues.length - 1 ? ' · ' : ''}
              </span>
            ))}
          </p>
        </div>
        <a className="button button-secondary" href={href(option, 'review')}>
          <CheckCheck className="button-icon" aria-hidden="true" />
          <span>Start reviewing</span>
        </a>
      </li>
      <li className="needs-row">
        <span className="needs-count needs-count-icon" aria-hidden="true">
          <Server className="inline-icon" />
        </span>
        <div className="needs-text">
          <p className="needs-title">{approvals.length} asking to join</p>
          <p className="needs-detail">{approvals.map((approval) => approval.what.replace(' wants to join', '').replace('An agent asks to sign in for Noor', "an agent for Noor")).join(' · ')}</p>
        </div>
        <Button>Review</Button>
      </li>
      {spendNear ? (
        <li className="needs-row" data-tone="warn">
          <span className="needs-count needs-count-icon" aria-hidden="true">
            <Gauge className="inline-icon" />
          </span>
          <div className="needs-text">
            <p className="needs-title">
              {spendNear.provider} is nearly at its cap
            </p>
            <p className="needs-detail">
              ${(spendNear.cap - spendNear.used).toFixed(2)} left of ${spendNear.cap} this month; hosted runs there stop at the cap.
            </p>
          </div>
          <Button>Raise the cap</Button>
        </li>
      ) : null}
    </ul>
  )
}

export const Continue = () => {
  const option = useOption()
  return (
    <ul className="continue-list" aria-label="Continue">
      {threads.map((thread) => (
        <li key={thread.id}>
          <a className="continue-card" href={href(option, 'make')}>
            <Art name={thread.art} alt="" />
            <span className="continue-text">
              <span className="continue-title">{thread.title}</span>
              <span className="continue-detail">
                {thread.mode} · version {thread.version} of {thread.of} · {thread.when}
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}

export const TeamNow = () => (
  <ul className="team-now" aria-label="Team now">
    {runs
      .filter((run) => run.state === 'running' || run.state === 'waiting')
      .map((run) => (
        <li key={run.id} className="team-row">
          <StateWord state={run.state} />
          <span className="team-what">{run.what}</span>
          <span className="team-meta">
            <PersonName who={run.who} viaAgent={run.viaAgent} /> · {run.machine} · {run.detail}
          </span>
        </li>
      ))}
    <li className="team-foot">
      <Eta>A new picture would start in about a minute.</Eta>
    </li>
  </ul>
)

export const MachineSentences = () => {
  const option = useOption()
  return (
    <ul className="machine-sentences" aria-label="Machines">
      {machines.map((machine) => (
        <li key={machine.id} className="machine-sentence" data-state={machine.state}>
          <span className="machine-dot" aria-hidden="true" />
          <span>
            <span className="machine-name">{machine.name}</span> <span className="machine-says">{machine.sentence}</span>
          </span>
          {machine.action ? (
            <a className="text-link" href={href(option, 'machines')}>
              {machine.action}
              <ArrowRight className="inline-icon" aria-hidden="true" />
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

const lanes: ReadonlyArray<{ machineId: string; blocks: ReadonlyArray<[PersonId, number]> }> = [
  { machineId: 'webber-desktop', blocks: [['sam', 6], ['webber', 4], ['noor', 5], ['sam', 3], ['jules', 4], ['webber', 6], ['noor', 3], ['sam', 5], ['webber', 4], ['sam', 3]] },
  { machineId: 'sam-tower', blocks: [['webber', 8], ['jules', 5], ['sam', 6], ['webber', 7], ['jules', 4], ['webber', 6], ['sam', 3]] },
  { machineId: 'noor-laptop', blocks: [['noor', 9], ['webber', 6], ['noor', 5]] },
  { machineId: 'studio-box', blocks: [['webber', 7], ['noor', 5]] },
]

export const BookingSheet = ({ compact }: { compact?: boolean }) => (
  <figure className={`booking${compact ? ' booking-compact' : ''}`} aria-labelledby="booking-caption">
    <figcaption id="booking-caption" className="booking-caption">
      <span>{compact ? "Your run goes to Sam's tower; it is free now." : 'Who each machine served, last two hours'}</span>
      <span className="booking-legend">
        {(Object.keys(people) as PersonId[]).map((who) => (
          <PersonName key={who} who={who} />
        ))}
      </span>
    </figcaption>
    <div className="booking-grid">
      <div className="booking-times" aria-hidden="true">
        <span>12:45</span>
        <span>13:15</span>
        <span>13:45</span>
        <span>14:15</span>
        <span className="booking-now-label">Now</span>
      </div>
      {lanes.map((lane) => {
        const machine = machines.find((candidate) => candidate.id === lane.machineId)
        if (!machine) return null
        const total = lane.blocks.reduce((sum, [, minutes]) => sum + minutes, 0)
        return (
          <div key={lane.machineId} className="booking-lane" data-state={machine.state}>
            <p className="booking-machine">
              <span className="booking-machine-name">{machine.name}</span>
              <span className="booking-machine-state">{machine.state === 'running' ? 'Busy' : machine.state === 'ready' ? 'Free' : machine.state === 'paused' ? 'Paused' : 'Offline'}</span>
            </p>
            <div className="booking-track" role="img" aria-label={`${machine.name}: ${Object.entries(machine.share).map(([who, share]) => `${people[who as PersonId].name} ${share}%`).join(', ') || 'no runs'}`}>
              <div className="booking-blocks" style={{ width: machine.state === 'offline' ? '62%' : machine.state === 'paused' ? '45%' : '88%' }}>
                {lane.blocks.map(([who, minutes], index) => (
                  <span key={`${who}-${index}`} className="booking-block" data-person={who} style={{ flexGrow: minutes / total }} />
                ))}
              </div>
              {machine.state === 'paused' ? <span className="booking-gap">Paused by Noor until 18:00</span> : null}
              {machine.state === 'offline' ? <span className="booking-gap">Offline since 14:02</span> : null}
              {machine.state === 'ready' ? <span className="booking-next" data-person="jules">Jules next</span> : null}
              <span className="booking-now" aria-hidden="true" />
            </div>
          </div>
        )
      })}
    </div>
  </figure>
)

export const RunsBoard = ({ rows, caption }: { rows: ReadonlyArray<Run>; caption: string }) => (
  <table className="board">
    <caption className="visually-hidden">{caption}</caption>
    <thead>
      <tr>
        <th scope="col">When</th>
        <th scope="col">What</th>
        <th scope="col">Who</th>
        <th scope="col" className="board-optional">Model</th>
        <th scope="col" className="board-optional">Machine</th>
        <th scope="col">State</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((run) => (
        <tr key={run.id} data-unseen={run.unseen ? 'true' : undefined} data-state={run.state}>
          <td className="board-when">{run.when}</td>
          <td className="board-what">
            {run.unseen ? <span className="board-new">New</span> : null}
            {run.what}
            {run.reason ? <span className="board-reason">{run.reason}</span> : null}
            {run.recovery ? (
              <button type="button" className="text-button board-recovery">
                <RotateCcw className="inline-icon" aria-hidden="true" />
                {run.recovery}
              </button>
            ) : null}
          </td>
          <td>
            <PersonName who={run.who} viaAgent={run.viaAgent} />
          </td>
          <td className="board-optional">{run.model}</td>
          <td className="board-optional">{run.machine}</td>
          <td className="board-state">
            <StateWord state={run.state} />
            <span className="board-detail">{run.batch ? `${run.batch.done} of ${run.batch.total}` : run.detail}</span>
          </td>
        </tr>
      ))}
    </tbody>
  </table>
)

export const rankedRuns = (): ReadonlyArray<Run> => {
  const order: Record<Run['state'], number> = { failed: 0, refused: 1, landed: 2, running: 3, waiting: 4, done: 5 }
  return [...runs].sort((left, right) => Number(Boolean(right.unseen)) - Number(Boolean(left.unseen)) || order[left.state] - order[right.state])
}
