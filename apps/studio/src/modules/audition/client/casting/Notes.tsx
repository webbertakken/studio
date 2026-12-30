import { PenLine } from 'lucide-react'
import { handsFree } from '../handsFree'
import type { DeskState } from '../soundsDesk'
import { FitMark, fitWordsOf } from './FitMark'
import { JudgeNotes } from './JudgeNotes'
import type { SaidOfSound } from './momentFacts'
import { Refuse, type RefuseProps } from './Refuse'
import type { Fit } from './theTen'

/** What is said of the sound in hand (docs/specs/010-audition/audition.md, The notes), and what can be done with it. */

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
          <FitMark fit={fit} /> {fitWordsOf('sound')[fit]}
        </p>
      )}
      {heard === null ? (
        <p className="cast-quiet cast-words">{hand.words}</p>
      ) : (
        <JudgeNotes said={heard} />
      )}
      {mayChoose && !isToday ? <Refuse {...props} /> : null}
    </section>
  )
}
