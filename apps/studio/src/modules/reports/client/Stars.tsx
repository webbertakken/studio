import { Star } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Pill } from '../../../design/controls'
import {
  REPORT_LIMITS,
  type SeenReport,
  STARS_THAT_SETTLE,
  type StarsGiven,
} from '../../../shared/reports/reportsApi'

const EACH = [1, 2, 3, 4, 5] as const

/** With this many or fewer and words, a report is open again. */
const STARS_THAT_REOPEN = 2

const starsInWords = (many: number): string => `${many} ${many === 1 ? 'star' : 'stars'}`

type Props = {
  readonly stars: SeenReport['stars']
  /** Gives them; false when they did not arrive. */
  readonly onGive: (stars: StarsGiven) => Promise<boolean>
}

const Given = ({ given }: { given: number }) => (
  <span className="report-stars-given">
    <span className="visually-hidden">{starsInWords(given)}</span>
    {EACH.map((each) => (
      <Star key={each} aria-hidden="true" data-on={each <= given || undefined} />
    ))}
  </span>
)

/**
 * How well the answer did (docs/specs/012-reports/reports.md, The stars): a press gives them at once, and few of them ask
 * what is missing.
 */
export const Stars = ({ stars, onGive }: Props) => {
  const [isOpen, setOpen] = useState(stars === null)
  const [given, setGiven] = useState(stars?.given ?? 0)
  const [words, setWords] = useState(stars?.words ?? '')
  const [failed, setFailed] = useState(false)
  const [isSending, setSending] = useState(false)
  const change = useRef<HTMLButtonElement>(null)
  const id = useId()
  const isAsking = given > 0 && given < STARS_THAT_SETTLE

  const give = async (many: number, said: string | null) => {
    setSending(true)
    const arrived = await onGive({ given: many, words: said })
    setSending(false)
    setFailed(!arrived)
    return arrived
  }
  const sendWords = async () => {
    if (isSending || !(await give(given, words.trim() || null))) return
    setOpen(false)
    requestAnimationFrame(() => change.current?.focus())
  }
  const press = async (many: number) => {
    if (isSending) return
    setGiven(many)
    if ((await give(many, null)) && many >= STARS_THAT_SETTLE) {
      setWords('')
      setOpen(false)
      requestAnimationFrame(() => change.current?.focus())
    }
  }

  if (!isOpen)
    return (
      <div className="report-stars">
        <Given given={given} />
        {words ? <p className="report-said">{words}</p> : null}
        <button type="button" className="text-link" ref={change} onClick={() => setOpen(true)}>
          Change
        </button>
      </div>
    )
  return (
    <div className="report-stars">
      <fieldset className="report-stars-row">
        <legend className="visually-hidden">How well did this answer do?</legend>
        {EACH.map((each) => (
          <button
            key={each}
            type="button"
            className="report-star"
            aria-label={starsInWords(each)}
            aria-pressed={given === each}
            data-on={each <= given || undefined}
            onClick={() => void press(each)}
          >
            <Star aria-hidden="true" />
          </button>
        ))}
      </fieldset>
      {isAsking ? (
        <form
          className="report-field"
          onSubmit={(event) => {
            event.preventDefault()
            void sendWords()
          }}
        >
          <label htmlFor={id}>What is still missing?</label>
          <textarea
            id={id}
            className="report-input"
            rows={3}
            maxLength={REPORT_LIMITS.words}
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          {given <= STARS_THAT_REOPEN ? (
            <p className="quiet type-label">With your words it is opened again.</p>
          ) : null}
          <div className="row-actions">
            <Pill variant="primary" type="submit" aria-disabled={isSending}>
              Send
            </Pill>
          </div>
        </form>
      ) : null}
      {failed ? (
        <p className="row-refusal" role="alert">
          Your stars did not arrive. Press again.
        </p>
      ) : null}
    </div>
  )
}
