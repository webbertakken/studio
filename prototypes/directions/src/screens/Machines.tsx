import { Pause, Plus } from 'lucide-react'

import { machines, type PersonId, pendingMachine, people } from '../data'
import { useOption } from '../options'
import { Button, PersonName, SectionHeading } from '../parts'
import { BookingSheet } from './shared'

const ShareBar = ({ share }: { share: Partial<Record<PersonId, number>> }) => {
  const option = useOption()
  const entries = Object.entries(share) as Array<[PersonId, number]>
  if (entries.length === 0) return <p className="muted">No runs today.</p>
  return (
    <div className="share">
      {option === 'b' ? (
        <div className="share-bar" aria-hidden="true">
        {entries.map(([who, percent]) => (
          <span key={who} className="share-part" data-person={who} style={{ flexGrow: percent }} />
          ))}
        </div>
      ) : null}
      <p className="share-words">
        Served today:{' '}
        {entries.map(([who, percent], index) => (
          <span key={who}>
            <PersonName who={who} /> {percent}%{index < entries.length - 1 ? ', ' : ''}
          </span>
        ))}
      </p>
    </div>
  )
}

export const Machines = () => {
  const option = useOption()
  return (
    <div className="machines">
      <p className="lede">Two of four machines are taking work. A new picture starts in about a minute.</p>
      <section className="pending" aria-labelledby="h-pending">
        <div>
          <h2 id="h-pending">{pendingMachine.name} wants to join</h2>
          <p className="muted">
            {pendingMachine.gpu} · {pendingMachine.memory} · asked {pendingMachine.requested}. Once approved it takes work from everyone in turn.
          </p>
        </div>
        <div className="row-actions">
          <Button>Decline</Button>
          <Button variant="primary">Approve</Button>
        </div>
      </section>
      {option === 'b' ? <BookingSheet /> : null}
      <ul className="machine-list">
        {machines.map((machine) => (
          <li key={machine.id} className="machine" data-state={machine.state}>
            <div className="machine-head">
              <h2>
                <span className="machine-dot" aria-hidden="true" />
                {machine.name}
              </h2>
              <p className="machine-says">{machine.sentence}</p>
            </div>
            <dl className="machine-facts">
              <div>
                <dt>GPU</dt>
                <dd>
                  {machine.gpu}, {machine.memory}
                </dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd>{people[machine.owner].name}</dd>
              </div>
              <div>
                <dt>Warm</dt>
                <dd>{machine.warm.length ? machine.warm.join(', ') : 'Nothing loaded'}</dd>
              </div>
              <div>
                <dt>Runs today</dt>
                <dd>{machine.runsToday}</dd>
              </div>
            </dl>
            <ShareBar share={machine.share} />
            {machine.owner === 'webber' ? (
              <div className="row-actions">
                {machine.action ? <Button variant="primary">{machine.action}</Button> : null}
                {machine.state === 'running' || machine.state === 'ready' ? (
                  <Button icon={Pause}>Pause</Button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <SectionHeading>Add a machine</SectionHeading>
      <p className="muted">
        Install the worker on a PC with an NVIDIA GPU and sign in; it shows up here for approval. <Button variant="quiet" icon={Plus}>Copy the install command</Button>
      </p>
    </div>
  )
}
