import { CircleAlert, Clock, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { type Asset, type Person, type PersonId, people, queueSummary, type Run, type RunState } from './data'
import { useOption } from './options'

export const Art = ({ name, alt, className }: { name: string; alt: string; className?: string }) => (
  <img className={className ?? 'art'} src={`/work/${name}.webp`} alt={alt} loading="lazy" />
)

export const Avatar = ({ person, size = 'small' }: { person: Person; size?: 'small' | 'large' }) => (
  <span className={`avatar avatar-${size}`} data-person={person.id} aria-hidden="true">
    {person.initials}
  </span>
)

export const Ink = ({ who }: { who: PersonId }) => (
  <span className="ink" data-person={who}>
    <span className="ink-swatch" aria-hidden="true" />
    {people[who].name}
  </span>
)

const runStateWords: Record<RunState, string> = {
  waiting: 'Waiting',
  running: 'Running',
  landed: 'Landed',
  done: 'Done',
  failed: 'Failed',
  refused: 'Refused',
}

export const StateWord = ({ state }: { state: RunState }) => (
  <span className="state-word" data-state={state}>
    <span className="state-mark" aria-hidden="true" />
    {runStateWords[state]}
  </span>
)

export const StatusWord = ({ status }: { status: Asset['status'] }) => (
  <span className="status-word" data-status={status}>
    {status}
  </span>
)

export const Button = ({
  children,
  variant = 'secondary',
  icon: Icon,
  shortcut,
  className,
}: {
  children: ReactNode
  variant?: 'primary' | 'secondary' | 'quiet'
  icon?: LucideIcon
  shortcut?: string
  className?: string
}) => (
  <button type="button" className={`button button-${variant}${className ? ` ${className}` : ''}`}>
    {Icon ? <Icon className="button-icon" aria-hidden="true" /> : null}
    <span>{children}</span>
    {shortcut ? <kbd>{shortcut}</kbd> : null}
  </button>
)

export const QueuePill = () => (
  <button type="button" className="queue-pill" aria-label="Queue: 3 running, 5 waiting; a new run waits about a minute">
    <span className="queue-pulse" aria-hidden="true" />
    <span>
      {queueSummary.running} running · {queueSummary.waiting} waiting
    </span>
  </button>
)

export const SectionHeading = ({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) => (
  <div className="section-heading">
    <h2 id={id}>{children}</h2>
    {action}
  </div>
)

export const WallLabel = ({ asset, full }: { asset: Asset; full?: boolean }) => (
  <div className={`wall-label${full ? ' wall-label-full' : ''}`}>
    <p className="wall-label-number">No. {asset.accession}</p>
    <p className="wall-label-title">{asset.title}</p>
    <p className="wall-label-line">
      {people[asset.who].name}, {asset.made.toLowerCase()}
    </p>
    <p className="wall-label-line">
      {asset.model} on {asset.machine}
    </p>
    {full ? (
      <>
        <p className="wall-label-line">{asset.size}</p>
        <p className="wall-label-credit">{asset.delivered ? `Sent to ${asset.delivered}` : 'Not sent anywhere yet'}</p>
      </>
    ) : null}
  </div>
)

export const RunReason = ({ run }: { run: Run }) =>
  run.reason ? (
    <p className="run-reason">
      <CircleAlert className="inline-icon" aria-hidden="true" />
      {run.reason}
    </p>
  ) : null

export const Eta = ({ children }: { children: ReactNode }) => (
  <span className="eta">
    <Clock className="inline-icon" aria-hidden="true" />
    {children}
  </span>
)

export const PersonName = ({ who, viaAgent }: { who: PersonId; viaAgent?: string }) => {
  const option = useOption()
  if (option === 'b') return <Ink who={who} />
  return (
    <span className="person-name">
      {people[who].name}
      {viaAgent ? <span className="muted"> via {viaAgent}</span> : null}
    </span>
  )
}
