import { Pill } from '../../../design/controls'
import type { Word } from '../../../shared/games/gamesApi'
import { became, mayTakeBack, wordsOf } from './boardWords'

/** What was said of an item, and what became of each word. */
export const SaidWords = ({
  words,
  mayTake,
  now,
  onTakeBack,
}: {
  readonly words: readonly Word[]
  readonly mayTake: boolean
  readonly now: Date
  readonly onTakeBack: (word: string) => void
}) =>
  words.length === 0 ? null : (
    <ul className="gm-said" aria-label="What was said">
      {words.map((word) => (
        <li key={word.id} data-state={word.state}>
          <p>
            <span className="gm-yours">{word.mine ? 'You' : word.by}</span> {wordsOf(word)}
          </p>
          <output className="quiet type-label">
            {word.byAgent ? 'Said by an agent. ' : ''}
            {word.reach === 'line' ? 'For all from now on. ' : ''}
            {became(word, now)}
          </output>
          {mayTake && mayTakeBack(word) ? (
            <Pill variant="quiet" onClick={() => onTakeBack(word.id)}>
              Take it back
            </Pill>
          ) : null}
        </li>
      ))}
    </ul>
  )
