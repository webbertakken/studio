// Review (information-architecture.md, Review): queues as pills with their counts; the current one
// says "n of m" over a thin progress line; one item at a time, large, with its title, maker and
// model; three verdicts (R asks for a reason, → skips, A accepts) and U undoes the last, announced
// in a status line with Undo. An accepted asset can go on to a connected app that takes its kind.
import { Check, ChevronRight, X } from 'lucide-react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { AudioPlayer } from '../../../design/audio/AudioPlayer'
import { Pill } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import type { AppView } from '../../../shared/apps'
import { projectName } from '../../../shared/projectNames'
import type { ReviewItem, ReviewQueue } from '../../../shared/review'
import type { ReviewApi } from './reviewApi'

type Last = {
  readonly item: ReviewItem
  readonly verdict: 'accepted' | 'rejected'
  readonly delivered?: string
}

export type ReviewPosition = {
  readonly item: ReviewItem | null
  readonly position: number
  readonly total: number
}

type ReviewProps = {
  readonly queues: ReadonlyArray<ReviewQueue>
  /** The queue in view, and where it stood when the page loaded. */
  readonly queue: string | undefined
  readonly first: ReviewPosition | undefined
  readonly onQueue: (queue: string) => void
  readonly apps: ReadonlyArray<AppView>
  readonly api: Pick<ReviewApi, 'next' | 'verdict' | 'undo' | 'deliver'>
  readonly onChanged: () => Promise<void>
}

/** The destinations an accepted asset may go to: approved apps whose destination takes its kind. */
export const destinationsFor = (apps: ReadonlyArray<AppView>, kind: string) =>
  apps
    .filter((app) => app.status === 'approved')
    .flatMap((app) =>
      app.destinations
        .filter((destination) => destination.kinds.includes(kind))
        .map((destination) => ({ app, destination })),
    )

const failure = (result: ApiResult<unknown>) => (result.ok ? undefined : result.error.error)

const ItemFace = ({ item }: { item: ReviewItem }) => {
  if (item.url === null)
    return <p className="stage-art stage-empty">Its file is missing; reject it or skip.</p>
  if (item.kind === 'sound')
    return (
      <span className="review-audio">
        <AudioPlayer src={item.url} title={item.title} />
      </span>
    )
  return <img className="stage-art" src={item.url} alt={item.title} />
}

const RejectForm = ({
  onReject,
  onKeep,
}: {
  onReject: (reason: string) => void
  onKeep: () => void
}) => {
  const [reason, setReason] = useState('')
  const reasonId = useId()
  return (
    <form
      className="review-reason"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        if (reason.trim()) onReject(reason.trim())
      }}
    >
      <label htmlFor={reasonId} className="type-label">
        Why is it rejected? Its maker reads this.
      </label>
      <input
        id={reasonId}
        className="field"
        // The field opens because the reviewer pressed Reject: the words go straight in.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <span className="row-actions">
        <Pill type="submit" variant="primary" disabled={!reason.trim()}>
          Reject
        </Pill>
        <Pill variant="quiet" onClick={onKeep}>
          Keep it
        </Pill>
      </span>
    </form>
  )
}

const LastLine = ({
  last,
  apps,
  onUndo,
  onDeliver,
}: {
  last: Last | undefined
  apps: ReadonlyArray<AppView>
  onUndo: () => void
  onDeliver: (appId: string, destinationId: string, label: string) => void
}) => {
  const onward =
    last?.verdict === 'accepted' && !last.delivered ? destinationsFor(apps, last.item.kind) : []
  return (
    <output className="review-last">
      {last ? (
        <>
          <span>
            {last.verdict === 'accepted' ? 'Accepted' : 'Rejected'} “{last.item.title}”
            {last.delivered ? `, sent to ${last.delivered}` : ''}.
          </span>
          <Pill variant="quiet" onClick={onUndo}>
            Undo <kbd>U</kbd>
          </Pill>
          {onward.map(({ app, destination }) => (
            <Pill
              key={`${app.id}/${destination.id}`}
              variant="secondary"
              onClick={() =>
                onDeliver(app.id, destination.id, `${app.name} · ${destination.label}`)
              }
            >
              Send to {app.name} · {destination.label}
            </Pill>
          ))}
        </>
      ) : null}
    </output>
  )
}

const QueuePills = ({
  queues,
  queue,
  onQueue,
}: Pick<ReviewProps, 'queues' | 'queue' | 'onQueue'>) => (
  <div className="segmented" role="radiogroup" aria-label="Queue">
    {queues.map((each) => (
      <label key={each.id} className="segment">
        <input
          type="radio"
          name="review-queue"
          checked={queue === each.id}
          onChange={() => onQueue(each.id)}
        />
        <span>
          {projectName(each.id)} <span className="quiet tabular">{each.waiting}</span>
        </span>
      </label>
    ))}
  </div>
)

export const Review = ({ queues, queue, first, onQueue, apps, api, onChanged }: ReviewProps) => {
  const [skipped, setSkipped] = useState<ReadonlyArray<string>>([])
  const [at, setAt] = useState<ReviewPosition | undefined>(first)
  const [last, setLast] = useState<Last | undefined>()
  const [rejecting, setRejecting] = useState(false)
  const [problem, setProblem] = useState<string | undefined>()
  const item = at?.item ?? null
  useRoom(item?.kind === 'sound' ? null : (item?.url ?? null))

  const read = async (skip: ReadonlyArray<string>) => {
    if (!queue) return
    const result = await api.next(queue, skip)
    setProblem(failure(result))
    if (result.ok) setAt(result.value)
  }

  const running = useRef(false)
  /** One press at a time, so none falls on a work not seen yet; it answers whether the queues' counts changed. */
  const once = async (press: () => Promise<boolean>) => {
    if (running.current) return
    running.current = true
    let changed = false
    try {
      changed = await press()
    } finally {
      running.current = false
    }
    if (changed) await onChanged()
  }

  const decide = async (verdict: 'accept' | 'reject', why?: string) => {
    if (!item) return false
    const result = await api.verdict(item.id, verdict, why)
    setProblem(failure(result))
    if (!result.ok) return false
    setLast({ item: result.value, verdict: verdict === 'accept' ? 'accepted' : 'rejected' })
    setRejecting(false)
    await read(skipped)
    return true
  }

  const skip = async () => {
    if (!item) return false
    const next = [...skipped, item.id]
    setSkipped(next)
    await read(next)
    return false
  }

  const undo = async () => {
    if (!last) return false
    const result = await api.undo(last.item.id)
    setProblem(failure(result))
    if (!result.ok) return false
    setLast(undefined)
    await read(skipped)
    return true
  }

  const deliver = async (appId: string, destinationId: string, label: string) => {
    if (!last) return false
    const result = await api.deliver(appId, destinationId, last.item.asset)
    setProblem(failure(result))
    if (result.ok) setLast({ ...last, delivered: label })
    return false
  }

  const keys: Readonly<Record<string, () => void>> = {
    a: () => void once(() => decide('accept')),
    r: () => setRejecting(true),
    arrowright: () => void once(skip),
    u: () => void once(undo),
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        // What lies over the page has the keys, such as the form of a report.
        document.querySelector('dialog[open]') !== null
      const action = keys[event.key.toLowerCase()]
      if (typing || event.metaKey || event.ctrlKey || event.altKey || !action) return
      event.preventDefault()
      if (!event.repeat) action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (queues.length === 0)
    return (
      <p className="empty-line">
        Nothing waits for review. Send a picture from Make or the Library, and it waits here.
      </p>
    )

  return (
    <div className="review">
      <div className="review-top">
        <QueuePills queues={queues} queue={queue} onQueue={onQueue} />
        {at && at.total > 0 ? (
          <div className="review-progress">
            <span className="type-label tabular">
              {at.position} of {at.total}
            </span>
            <progress max={at.total} value={at.position} aria-label="Through the queue" />
          </div>
        ) : null}
      </div>
      {item ? (
        <section className="review-item" aria-labelledby="review-title">
          <ItemFace item={item} />
          <div className="review-caption">
            <h2 className="type-title" id="review-title">
              {item.title}
            </h2>
            <p className="quiet type-label">
              {item.sentBy.name}
              {item.model ? ` · ${item.model}` : ''}
            </p>
          </div>
          {rejecting ? (
            <RejectForm
              onReject={(reason) => void once(() => decide('reject', reason))}
              onKeep={() => setRejecting(false)}
            />
          ) : (
            <div className="review-verdicts">
              <Pill icon={X} onClick={() => setRejecting(true)}>
                Reject <kbd>R</kbd>
              </Pill>
              <Pill icon={ChevronRight} variant="quiet" onClick={() => void once(skip)}>
                Skip <kbd>→</kbd>
              </Pill>
              <Pill
                icon={Check}
                variant="primary"
                onClick={() => void once(() => decide('accept'))}
              >
                Accept <kbd>A</kbd>
              </Pill>
            </div>
          )}
        </section>
      ) : (
        <p className="empty-line">
          {skipped.length > 0
            ? 'Only skipped work is left in this queue.'
            : 'This queue is done. Everything in it has a verdict.'}
        </p>
      )}
      {problem ? (
        <p className="row-refusal" role="alert">
          {problem}
        </p>
      ) : null}
      <LastLine
        last={last}
        apps={apps}
        onUndo={() => void once(undo)}
        onDeliver={(appId, destinationId, label) =>
          void once(() => deliver(appId, destinationId, label))
        }
      />
    </div>
  )
}
