import { type ReactNode, useId, useState } from 'react'
// Machines (information-architecture.md, Jobs, Machines, Models, Settings): one sentence first,
// then the machines asking to join (the owner approves or turns them away), then a card per
// machine: what it does now, its memory, its models, and for the owner whose it is, Pause or Resume, and
// Remove once it is offline.
import { inView } from '../../../client/inView'
import { ago, useNow } from '../../../client/time'
import { useSettle } from '../../../client/useSettle'
import { Pill, type RunState, SectionHeading, StateWord } from '../../../design/controls'
import { type Member, personName } from '../../../shared/team'
import type { PendingWorkerView, WorkerView } from '../../../shared/types/worker'
import type { GenerationApi } from './generationApi'

const numberWords = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

const counted = (count: number) => numberWords[count] ?? String(count)

/** Whether a machine takes work now: connected, switched on and not paused. */
export const takesWork = (machine: Pick<WorkerView, 'status' | 'paused'>): boolean =>
  (machine.status === 'online' || machine.status === 'idle') && machine.paused !== true

/** Whether a machine may be removed: gone, with no job in its hands (worker-pool.md). */
const removable = (machine: Pick<WorkerView, 'status' | 'currentJobId'>): boolean =>
  machine.status === 'offline' && machine.currentJobId === null

/** The page's first sentence: how many machines take work. */
export const machinesSentence = (
  machines: ReadonlyArray<Pick<WorkerView, 'status' | 'paused'>>,
) => {
  const taking = machines.filter(takesWork).length
  if (machines.length === 0)
    return 'No machines yet. A teammate installs the studio worker to share a GPU.'
  if (machines.length === 1)
    return taking === 1 ? 'The one machine is taking work.' : 'The one machine is not taking work.'
  if (taking === machines.length) return `All ${machines.length} machines are taking work.`
  const total =
    machines.length < numberWords.length ? counted(machines.length).toLowerCase() : machines.length
  return `${counted(taking)} of ${total} machines ${taking > 1 ? 'are' : 'is'} taking work.`
}

const machineState = (machine: WorkerView): { state: RunState; words: string } => {
  if (machine.paused) return { state: 'waiting', words: 'Paused' }
  if (machine.status === 'offline') return { state: 'failed', words: 'Offline' }
  if (machine.status === 'disabled') return { state: 'waiting', words: 'Switched off' }
  if (machine.currentJobId) return { state: 'running', words: 'Running' }
  return { state: 'done', words: 'Ready' }
}

const nowWords = (machine: WorkerView, now: Date): string => {
  if (machine.paused)
    return machine.pauseReason
      ? `Paused by ${machine.pausedBy ?? 'the owner'}: ${machine.pauseReason}`
      : `Paused by ${machine.pausedBy ?? 'the owner'}.`
  if (machine.status === 'offline')
    return machine.lastHeartbeatAt
      ? `Last seen ${ago(machine.lastHeartbeatAt, now)}.`
      : 'Not seen since it joined.'
  if (machine.status === 'disabled') return 'Its owner has switched sharing off.'
  if (machine.currentJobId) return 'Running a job now.'
  return 'Waiting for work.'
}

type Person = Pick<Member, 'id' | 'name' | 'email'>

type MachinesProps = {
  readonly owner: boolean
  readonly machines: ReadonlyArray<WorkerView>
  readonly joins: ReadonlyArray<PendingWorkerView>
  /** Whom a machine can belong to; only the owner is asked. */
  readonly people: ReadonlyArray<Person>
  readonly api: Pick<
    GenerationApi,
    'approveJoin' | 'rejectJoin' | 'setPaused' | 'setOwner' | 'setMayLendTo' | 'remove'
  >
  readonly onChanged: () => Promise<void>
  readonly now?: Date
}

/** Which computer asks: every name in the row is its own word, so the code is what the owner compares. */
const JoinCode = ({ join }: { join: PendingWorkerView }) => {
  const code = <strong className="join-code tabular">{join.code}</strong>
  return join.showsCode ? (
    <span>Let it join only if the studio worker on that computer shows this code: {code}</span>
  ) : (
    <span>
      It says it runs version {join.agentVersion}, which cannot show a code, so nothing here tells
      it from another computer. Update the studio worker on yours, and it shows this one: {code}
    </span>
  )
}

const names = (machines: PendingWorkerView['sameNameAs']): string =>
  machines.map((machine) => machine.machineName).join(', ')

/** What the asker says of itself that a machine here says too, and how little that proves. */
const JoinClaims = ({ join }: { join: PendingWorkerView }) => (
  <>
    {join.sameNameAs.length > 0 ? (
      <span className="type-label">
        <bdi>{names(join.sameNameAs)}</bdi> is already a machine here. Any computer can ask under
        that name.
      </span>
    ) : null}
    {join.sameMachineAs.length > 0 ? (
      <span className="type-label">
        It says it is the same machine as <bdi>{names(join.sameMachineAs)}</bdi>. The studio cannot
        check that.
      </span>
    ) : null}
  </>
)

const JoinRow = ({
  join,
  api,
  onChanged,
  now,
}: { join: PendingWorkerView; now: Date } & Pick<MachinesProps, 'api' | 'onChanged'>) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  const [asked, setAsked] = useState<'nothing' | 'why' | 'without a code'>('nothing')
  const [reason, setReason] = useState('')
  const reasonId = useId()
  const approve = () => void settle(() => api.approveJoin(join.id))
  const shownName = join.label ?? join.machineName
  return (
    <li>
      <span className="row-text join-text">
        <span>
          <bdi>{shownName}</bdi>{' '}
          <span className="quiet">
            (
            {shownName === join.machineName ? null : (
              <>
                <bdi>{join.machineName}</bdi>,{' '}
              </>
            )}
            <bdi>{join.username}</bdi>)
          </span>
        </span>
        <span className="quiet type-label">
          {join.vramTotalGb} GB · version {join.agentVersion} · asked {ago(join.requestedAt, now)}{' '}
          from {join.askedFrom ?? 'an unknown place'}
        </span>
        <JoinClaims join={join} />
        <JoinCode join={join} />
      </span>
      {asked === 'without a code' ? (
        <fieldset className="row-confirm">
          <legend className="visually-hidden">Let {shownName} join without comparing a code</legend>
          <span>
            Let it join without comparing a code? Only if you are setting that computer up right
            now.
          </span>
          <span className="row-actions">
            <Pill variant="primary" disabled={busy} onClick={approve}>
              Let it join
            </Pill>
            {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
            <Pill variant="quiet" autoFocus onClick={() => setAsked('nothing')}>
              Not yet
            </Pill>
          </span>
        </fieldset>
      ) : (
        <span className="row-actions">
          <Pill
            variant={join.showsCode ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => (join.showsCode ? approve() : setAsked('without a code'))}
          >
            Let it join
          </Pill>
          {asked === 'why' ? null : (
            <Pill variant="quiet" disabled={busy} onClick={() => setAsked('why')}>
              Turn away
            </Pill>
          )}
        </span>
      )}
      {asked === 'why' ? (
        <form
          className="row-confirm"
          onSubmit={(event) => {
            event.preventDefault()
            void settle(() => api.rejectJoin(join.id, reason.trim()))
          }}
        >
          <label className="visually-hidden" htmlFor={reasonId}>
            Why it is turned away
          </label>
          <input
            id={reasonId}
            className="field"
            placeholder="Why (its owner sees this)"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <Pill variant="primary" type="submit" disabled={busy}>
            Turn away
          </Pill>
          <Pill variant="quiet" onClick={() => setAsked('nothing')}>
            Keep asking
          </Pill>
        </form>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

/** A machine's controls with Remove among them; pressed, it asks its one question in their place. */
const Removable = ({
  machineName,
  busy,
  onRemove,
  children,
}: {
  readonly machineName: string
  readonly busy: boolean
  readonly onRemove: () => void
  readonly children: ReactNode
}) => {
  const [question, setQuestion] = useState<'not asked' | 'open' | 'answered'>('not asked')
  // Each press replaces the button it was made on, so focus goes on to what took its place.
  return question === 'open' ? (
    <fieldset className="row-confirm">
      <legend className="visually-hidden">Remove {machineName}</legend>
      <span>
        Remove {machineName}? It leaves the studio. If it comes back, it asks to join again.
      </span>
      <span className="row-actions">
        <Pill variant="primary" disabled={busy} onClick={onRemove}>
          Remove
        </Pill>
        {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
        <Pill variant="quiet" autoFocus onClick={() => setQuestion('answered')}>
          Keep
        </Pill>
      </span>
    </fieldset>
  ) : (
    <span className="row-actions">
      {children}
      <Pill
        variant="quiet"
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={question === 'answered'}
        onClick={() => setQuestion('open')}
      >
        Remove
      </Pill>
    </span>
  )
}

/**
 * What the studio's owner says of a machine: whose it is, and whom it may lend to (worker-pool.md,
 * Shared machines and Lending). The choice stands while it is saved, and goes back when it is
 * refused; the field keeps the focus throughout.
 */
const OwnersChoice = ({
  machineName,
  words,
  value,
  options,
  nobody,
  gone,
  onChosen,
}: {
  readonly machineName: string
  /** What is chosen, as the card says it: "belongs to". */
  readonly words: string
  readonly value: string | undefined
  readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly nobody: string
  /** What a choice reads as that is no option any more. */
  readonly gone: string
  readonly onChosen: (id: string | null) => Promise<unknown>
}) => {
  const [chosen, setChosen] = useState<string | undefined>()
  const id = useId()
  const now = chosen ?? value ?? ''
  const isKnown = now === '' || options.some((option) => option.id === now)
  return (
    <span className="machine-owner">
      <label htmlFor={id}>{words.charAt(0).toUpperCase() + words.slice(1)}</label>
      <select
        id={id}
        className="field"
        aria-label={`${machineName} ${words}`}
        value={now}
        onChange={(event) => {
          setChosen(event.target.value)
          void onChosen(event.target.value || null).then(() => setChosen(undefined))
        }}
      >
        <option value="">{nobody}</option>
        {isKnown ? null : <option value={now}>{gone}</option>}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </span>
  )
}

const MachineCard = ({
  machine,
  others,
  owner,
  people,
  api,
  onChanged,
  now,
}: {
  machine: WorkerView
  others: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  owner: boolean
  now: Date
} & Pick<MachinesProps, 'api' | 'onChanged' | 'people'>) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  const [pausing, setPausing] = useState(false)
  const [reason, setReason] = useState('')
  const reasonId = useId()
  const { state, words } = machineState(machine)
  const pause = async () => {
    if (await settle(() => api.setPaused(machine.id, true, reason.trim()))) setPausing(false)
  }
  const hold = machine.paused ? (
    <Pill
      variant="secondary"
      disabled={busy}
      onClick={() => void settle(() => api.setPaused(machine.id, false, ''))}
    >
      Resume
    </Pill>
  ) : (
    <Pill variant="quiet" onClick={() => setPausing(true)}>
      Pause
    </Pill>
  )
  return (
    <li className="machine-card surface" {...inView('Machine', machine.id)}>
      <div className="machine-card-head">
        <h3 className="type-title machine-name">{machine.machineName}</h3>
        <StateWord state={state}>{words}</StateWord>
      </div>
      <p>{nowWords(machine, now)}</p>
      <p className="quiet type-label">
        {machine.username} · {machine.vramTotalGb} GB · {machine.supportedModels.length} models ·
        version {machine.agentVersion}
      </p>
      {owner ? (
        <>
          <OwnersChoice
            machineName={machine.machineName}
            words="belongs to"
            value={machine.ownerUid}
            options={people.map((person) => ({ id: person.id, name: personName(person) }))}
            nobody="Nobody"
            gone="Somebody who left"
            onChosen={(uid) => settle(() => api.setOwner(machine.id, uid))}
          />
          <OwnersChoice
            machineName={machine.machineName}
            words="may lend to"
            value={machine.mayLendTo}
            options={others.map(({ id, machineName }) => ({ id, name: machineName }))}
            nobody="No machine"
            gone="A machine that left"
            onChosen={(id) => settle(() => api.setMayLendTo(machine.id, id))}
          />
        </>
      ) : null}
      {owner ? (
        pausing && !machine.paused ? (
          <form
            className="machine-pause"
            onSubmit={(event) => {
              event.preventDefault()
              void pause()
            }}
          >
            <label className="visually-hidden" htmlFor={reasonId}>
              Why it is paused
            </label>
            <input
              id={reasonId}
              className="field"
              placeholder="Why (optional)"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <Pill variant="primary" type="submit" disabled={busy}>
              Pause
            </Pill>
            <Pill variant="quiet" onClick={() => setPausing(false)}>
              Keep running
            </Pill>
          </form>
        ) : removable(machine) ? (
          <Removable
            machineName={machine.machineName}
            busy={busy}
            onRemove={() => void settle(() => api.remove(machine.id))}
          >
            {hold}
          </Removable>
        ) : (
          <span className="row-actions">{hold}</span>
        )
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

export const Machines = ({
  owner,
  machines,
  joins,
  people,
  api,
  onChanged,
  now: givenNow,
}: MachinesProps) => {
  const now = useNow(givenNow)
  return (
    <div className="machines">
      <p className="type-headline machines-sentence">{machinesSentence(machines)}</p>
      {owner && joins.length > 0 ? (
        <section aria-labelledby="machines-joins">
          <SectionHeading id="machines-joins">Asking to join</SectionHeading>
          <ul className="rows">
            {joins.map((join) => (
              <JoinRow key={join.id} join={join} api={api} onChanged={onChanged} now={now} />
            ))}
          </ul>
        </section>
      ) : null}
      {machines.length > 0 ? (
        <section aria-labelledby="machines-all">
          <SectionHeading id="machines-all">Machines</SectionHeading>
          <ul className="machine-cards">
            {machines.map((machine) => (
              <MachineCard
                key={machine.id}
                machine={machine}
                others={machines.filter((other) => other.id !== machine.id)}
                owner={owner}
                people={people}
                api={api}
                onChanged={onChanged}
                now={now}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
