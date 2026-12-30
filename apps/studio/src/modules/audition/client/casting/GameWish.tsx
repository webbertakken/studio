import { useState } from 'react'
import { handsFree } from '../handsFree'
import type { Asking } from './castingDesk'
import { CastingWords } from './castingWords'
import { Panel } from './Panel'

/** A wish for the whole game, before it is made: how many open moments are cast anew by it, and how long that takes. */

type Props = {
  readonly words: string
  /** How many moments are open, and how many are settled and keep what they have. */
  readonly open: number
  readonly settled: number
  readonly hasJudge: boolean
  readonly asking: Asking | null
  readonly onAsk: (isAnew: boolean) => void
  readonly onClose: () => void
}

export const GameWish = ({ words, open, settled, hasJudge, asking, onAsk, onClose }: Props) => {
  const mayCast = open > 0 && hasJudge
  const [isAnew, setAnew] = useState(mayCast)
  const cost = CastingWords.costOf(open)
  return (
    <Panel title="For the whole game" note={`“${words}”`} onClose={onClose}>
      <fieldset className="game-wish">
        <legend className="visually-hidden">What it changes</legend>
        {!mayCast ? null : (
          <label>
            <input type="radio" name="game-wish" checked={isAnew} onChange={() => setAnew(true)} />
            <span>
              Cast {open === 1 ? 'the open moment' : `the ${open} open moments`} anew
              <small>
                {cost.sounds.toLocaleString('en')} sounds, {cost.takes} on one machine, without this
                page
              </small>
            </span>
          </label>
        )}
        <label>
          <input type="radio" name="game-wish" checked={!isAnew} onChange={() => setAnew(false)} />
          <span>
            Only what is cast from now on
            <small>What stands here stays as it is</small>
          </span>
        </label>
      </fieldset>
      {open > 0 && !hasJudge ? (
        <p className="cast-quiet">
          The studio has no judge for sounds yet, so casting the open moments anew is not offered.
        </p>
      ) : null}
      <footer>
        <span className="cast-quiet">
          {settled === 0
            ? 'What you kept stays.'
            : `What you kept stays, and so ${settled === 1 ? 'does the settled moment' : `do the ${settled} settled moments`}.`}
        </span>
        <button
          type="button"
          className="cast-button"
          data-primary
          disabled={asking !== null}
          {...handsFree}
          onClick={() => onAsk(isAnew)}
        >
          {asking === 'wish' ? 'Asked' : isAnew ? `Ask it and cast ${open} anew` : 'Ask it'}
        </button>
      </footer>
    </Panel>
  )
}
