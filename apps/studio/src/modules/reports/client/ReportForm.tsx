/**
 * The one form for a bug and for an idea (docs/specs/012-reports/reports.md, The form). It lies over the page it tells of,
 * outside the router, so it opens on a page that broke as well. What was written stays until it is sent.
 */
import { Bug, Lightbulb, X } from 'lucide-react'
import {
  type Dispatch,
  type FormEvent,
  type SetStateAction,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { lastErrors } from '../../../client/lastErrors'
import { signedIn } from '../../../client/session'
import { Pill } from '../../../design/controls'
import {
  REPORT_KINDS,
  REPORT_LIMITS,
  type ReportKind,
  type ReportSent,
} from '../../../shared/reports/reportsApi'
import type { Me } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { REPORT_FORM_ATTRIBUTE } from './capture/screenshot'
import { collectFacts } from './facts'
import type { SendOutcome } from './outbox'
import { PictureField } from './PictureField'
import { closeReport, outbox, reportForm, sentHere } from './reporting'
import { KIND_WORDS } from './reportWords'
import { type Picture, type TakePictures, usePicture, usePictureOnOpen } from './usePicture'
import { type Along, WhatGoesAlong } from './WhatGoesAlong'

const ICONS = { bug: Bug, idea: Lightbulb } as const
const CHOICES = { bug: 'A bug', idea: 'An improvement' } as const

/** What its reporter wrote or brought, which outlives a form that was closed. */
type Draft = { readonly title: string; readonly details: string; readonly chosen: Picture | null }

const NOTHING_WRITTEN: Draft = { title: '', details: '', chosen: null }

type Arrived = Exclude<SendOutcome, { is: 'refused' }>
type Send = (report: ReportSent, userId: string | null) => Promise<SendOutcome>

/** The letters that are left are told once they start to matter. */
const NEARLY_FULL = 0.85

const Left = ({ words, most }: { words: string; most: number }) =>
  words.length < most * NEARLY_FULL ? null : (
    <span className="type-label quiet tabular">{most - words.length} letters left</span>
  )

const Thanks = ({ outcome, onReports }: { outcome: Arrived; onReports: () => void }) => {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const isSent = outcome.is === 'sent'
  return (
    <div className="report-thanks">
      <h3 className="type-title" ref={heading} tabIndex={-1}>
        {isSent ? 'Thank you, it is in.' : 'It waits on this device.'}
      </h3>
      <p>
        {isSent
          ? 'Under My reports you see what becomes of it, and the answer once there is one.'
          : `The studio could not take it just now. It goes out by itself once it can${
              outcome.isKept ? '.' : ', so keep this page open until then.'
            }`}
      </p>
      <div className="row-actions">
        <Pill variant="primary" onClick={onReports}>
          My reports
        </Pill>
        <Pill onClick={closeReport}>Close</Pill>
      </div>
    </div>
  )
}

const useMe = (): Me | null => {
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => {
    signedIn
      .me()
      .then(setMe, (error: unknown) =>
        telemetry.transient('reports', 'a report does not know its reporter yet', { error }),
      )
  }, [])
  return me
}

const KindOfReport = ({
  kind,
  onKind,
}: {
  kind: ReportKind
  onKind: (kind: ReportKind) => void
}) => (
  <div className="segmented" role="radiogroup" aria-label="What it is">
    {REPORT_KINDS.map((each) => {
      const Icon = ICONS[each]
      return (
        <label key={each} className="segment">
          <input
            type="radio"
            name="report-kind"
            checked={each === kind}
            onChange={() => onKind(each)}
          />
          <span>
            <Icon className="inline-icon" aria-hidden="true" />
            {CHOICES[each]}
          </span>
        </label>
      )
    })}
  </div>
)

type WriteProps = {
  readonly kind: ReportKind
  readonly onKind: (kind: ReportKind) => void
  readonly draft: Draft
  readonly onDraft: Dispatch<SetStateAction<Draft>>
  readonly send: Send
  readonly take: TakePictures | undefined
  readonly onArrived: (outcome: Arrived) => void
}

/** The form itself, made anew at each opening: what it saw of the page before is of the past. */
const Write = ({ kind, onKind, draft, onDraft, send, take, onArrived }: WriteProps) => {
  const ids = { title: useId(), details: useId(), note: useId() }
  const titleField = useRef<HTMLInputElement>(null)
  const isGone = useRef(false)
  const [along] = useState<Along>(() => ({ ...collectFacts(), errors: lastErrors.all() }))
  const [isOnOpen, setOnOpen] = usePictureOnOpen()
  const picture = usePicture({
    chosen: draft.chosen,
    onChosen: (chosen) => onDraft((now) => ({ ...now, chosen })),
    isOnOpen,
    take,
  })
  const me = useMe()
  const [isSending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { title, details } = draft
  const words = KIND_WORDS[kind]

  useEffect(() => {
    isGone.current = false
    return () => {
      isGone.current = true
    }
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSending) return
    if (title.trim() === '') {
      setRefusal('Say in a few words what it is about first.')
      titleField.current?.focus()
      return
    }
    setRefusal(null)
    setSending(true)
    const itsPicture = await picture.ready()
    // Whoever closed the form while its picture was taken sent nothing.
    if (isGone.current) return
    const outcome = await send(
      {
        id: crypto.randomUUID(),
        kind,
        title: title.trim(),
        details: details.trim() || null,
        ...(along.version !== undefined && { version: along.version }),
        page: along.page,
        context: along.context.map(([name, value]) => [name, value]),
        errors: [...along.errors],
        picture: itsPicture,
      },
      me?.id ?? null,
    )
    setSending(false)
    if (outcome.is === 'refused') setRefusal(outcome.why)
    else onArrived(outcome)
  }

  return (
    <form className="report-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="report-fields">
        <div className="report-words">
          <KindOfReport kind={kind} onKind={onKind} />
          <div className="report-field">
            <label htmlFor={ids.title}>{words.ask}</label>
            <input
              id={ids.title}
              ref={titleField}
              data-first
              className="report-input"
              type="text"
              required
              autoComplete="off"
              maxLength={REPORT_LIMITS.title}
              value={title}
              aria-invalid={refusal !== null && title.trim() === ''}
              onChange={(event) => {
                onDraft((now) => ({ ...now, title: event.target.value }))
                setRefusal(null)
              }}
            />
            <Left words={title} most={REPORT_LIMITS.title} />
          </div>
          <div className="report-field">
            <label htmlFor={ids.details}>
              More about it <span className="quiet">(optional)</span>
            </label>
            <textarea
              id={ids.details}
              className="report-input"
              rows={5}
              maxLength={REPORT_LIMITS.details}
              value={details}
              aria-describedby={ids.note}
              onChange={(event) => onDraft((now) => ({ ...now, details: event.target.value }))}
            />
            <Left words={details} most={REPORT_LIMITS.details} />
            <p className="quiet" id={ids.note}>
              Please leave out personal information: all that you write is sent as it stands, with
              the picture and what goes along.
            </p>
          </div>
          <WhatGoesAlong along={along} me={me} />
        </div>
        <PictureField field={picture} isOnOpen={isOnOpen} onOnOpen={setOnOpen} />
      </div>
      <footer className="report-foot">
        {refusal === null ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
        <Pill variant="primary" type="submit" aria-disabled={isSending}>
          {isSending ? 'Sending…' : words.send}
        </Pill>
      </footer>
    </form>
  )
}

type Props = {
  readonly onReports: () => void
  readonly send?: Send
  readonly take?: TakePictures
}

export const ReportForm = ({ onReports, send = outbox.send, take }: Props) => {
  const { isOpen, kind } = reportForm.use()
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [draft, setDraft] = useState(NOTHING_WRITTEN)
  const [outcome, setOutcome] = useState<Arrived | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!isOpen) {
      if (element.open) element.close()
      return
    }
    if (element.open) return
    element.showModal()
    // On a touch screen the keyboard would cover the form before anybody has read it.
    if (matchMedia('(pointer: fine)').matches)
      element.querySelector<HTMLElement>('[data-first]')?.focus()
  }, [isOpen])

  return (
    <dialog
      ref={dialog}
      className="report-dialog"
      aria-labelledby={headingId}
      {...{ [REPORT_FORM_ATTRIBUTE]: '' }}
      onClose={() => {
        closeReport()
        setOutcome(null)
      }}
    >
      {isOpen ? (
        <>
          <header className="report-head">
            <h2 className="type-title" id={headingId}>
              {KIND_WORDS[kind].open}
            </h2>
            <button type="button" className="report-close" aria-label="Close" onClick={closeReport}>
              <X aria-hidden="true" />
            </button>
          </header>
          {outcome ? (
            <Thanks
              outcome={outcome}
              onReports={() => {
                closeReport()
                onReports()
              }}
            />
          ) : (
            <Write
              kind={kind}
              onKind={(next) => reportForm.set({ isOpen: true, kind: next })}
              draft={draft}
              onDraft={setDraft}
              send={send}
              take={take}
              onArrived={(arrived) => {
                setOutcome(arrived)
                setDraft(NOTHING_WRITTEN)
                sentHere.set(sentHere.get() + 1)
              }}
            />
          )}
        </>
      ) : null}
    </dialog>
  )
}
