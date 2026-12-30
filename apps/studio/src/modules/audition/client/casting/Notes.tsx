import { PenLine, Undo2 } from 'lucide-react'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { REFUSED_FOR, type Refusal, type RefusedFor } from '../../../../shared/casting/steering'
import { handsFree } from '../handsFree'
import type { DeskState } from '../soundsDesk'
import { FIT_WORDS, FitMark } from './FitMark'
import type { SaidOfSound } from './momentFacts'
import type { Fit } from './theTen'

/** What is said of the sound in hand (docs/specs/010-audition/audition.md, The notes), and what can be done with it. */

type Listed = CastingLine['shortlist'][number]
type Asked = Listed['best'][number]

/** A question a judge was asked, with what the right sound answers. */
const answered = ({ ask, wants }: Asked): string => `${ask} ${wants === 'yes' ? 'Yes.' : 'No.'}`

export const REASONS = [
  { why: 'wrong', key: 'A' },
  { why: 'ugly', key: 'S' },
  { why: 'tiring', key: 'D' },
  { why: 'alike', key: 'F' },
] as const satisfies readonly { why: RefusedFor; key: string }[]

const capital = (words: string): string => words.replace(/^./u, (letter) => letter.toUpperCase())

type RefuseProps = {
  readonly refusal: Refusal | null
  readonly hasKeys: boolean
  readonly onRefuse: (why: RefusedFor) => void
  readonly onForgive: () => void
}

const Refuse = ({ refusal, hasKeys, onRefuse, onForgive }: RefuseProps) => (
  <fieldset className="cast-refuse" aria-label="Turn it down">
    <span className="cast-quiet">{refusal === null ? 'Not this one?' : 'Turned down:'}</span>
    {REASONS.map(({ why, key }) => (
      <button
        key={why}
        type="button"
        className="chip"
        aria-pressed={refusal?.why === why}
        {...handsFree}
        onClick={() => (refusal?.why === why ? onForgive() : onRefuse(why))}
      >
        {capital(REFUSED_FOR[why])}
        {hasKeys ? <kbd aria-hidden>{key}</kbd> : null}
      </button>
    ))}
    {refusal === null ? null : (
      <button type="button" className="cast-link" {...handsFree} onClick={onForgive}>
        <Undo2 aria-hidden /> Take that back
      </button>
    )}
  </fieldset>
)

type Props = RefuseProps & {
  readonly hand: NonNullable<DeskState['hand']>
  /** What the judge said of it; null when nobody judged it. */
  readonly heard: SaidOfSound['heard'] | null
  readonly fit: Fit | null
  readonly mayChoose: boolean
  readonly onMore: () => void
  readonly onWords: () => void
}

export const Notes = (props: Props) => {
  const { hand, heard, fit, mayChoose, hasKeys, onMore, onWords } = props
  const isToday = hand.kind === 'today'
  return (
    <section className="cast-notes" aria-label="The sound in hand">
      <header>
        <h3>{hand.name}</h3>
        {isToday ? null : (
          <p className="cast-tools">
            {mayChoose ? (
              <button type="button" className="cast-button" {...handsFree} onClick={onMore}>
                More like it {hasKeys ? <kbd aria-hidden>L</kbd> : null}
              </button>
            ) : null}
            <button type="button" className="cast-button" {...handsFree} onClick={onWords}>
              <PenLine aria-hidden /> Its words <kbd aria-hidden>N</kbd>
            </button>
          </p>
        )}
      </header>
      {fit === null ? null : (
        <p className="cast-fit">
          <FitMark fit={fit} /> {FIT_WORDS[fit]}
        </p>
      )}
      {heard === null ? (
        <p className="cast-quiet cast-words">{hand.words}</p>
      ) : (
        <dl>
          {heard.heard === null ? null : (
            <>
              <dt>Hears</dt>
              <dd>{heard.heard}</dd>
            </>
          )}
          {heard.best.length === 0 ? null : (
            <>
              <dt>Meets</dt>
              <dd>{heard.best.map(answered).join(' ')}</dd>
            </>
          )}
          {heard.worst === null ? null : (
            <>
              <dt>Meets least</dt>
              <dd>{heard.worst.ask}</dd>
            </>
          )}
          {heard.change === null ? null : (
            <>
              <dt>Would change</dt>
              <dd>{heard.change}</dd>
            </>
          )}
        </dl>
      )}
      {mayChoose && !isToday ? <Refuse {...props} /> : null}
    </section>
  )
}
