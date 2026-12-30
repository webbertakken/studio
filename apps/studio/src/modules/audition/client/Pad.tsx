import { Ban, Check, Plus, X } from 'lucide-react'
import { memo } from 'react'
import { REFUSED_FOR, type RefusedFor } from '../../../shared/casting/steering'
import { FitMark, fitWordsOf } from './casting/FitMark'
import type { Fit } from './casting/theTen'
import { handsFree } from './handsFree'
import { Outline } from './Outline'
import type { DeskState, SoundsDesk, StandingSound } from './soundsDesk'

/** One sound as a pad: its key, its outline and its name; it says by shape whether it was heard and whether it is in. */

type Props = {
  readonly desk: Pick<SoundsDesk, 'press'>
  /** Keeps the sound in hand, or takes it out; the same function each time. */
  readonly onKeep: () => void
  readonly sound: StandingSound
  readonly name: string
  readonly label: string | null
  readonly shape: readonly number[]
  readonly isHeard: boolean
  /** How it fits beside the others of its ten; null until it was heard. */
  readonly fit?: Fit | null
  /** Why it was turned down; 'none' when he gave no reason. */
  readonly refused?: RefusedFor | 'none' | null
  readonly isIn: boolean
  readonly isInHand: boolean
  readonly mayChoose: boolean
  /** What is heard now, when it is this sound; else null. */
  readonly sounding: DeskState['sounding']
}

const refusedWords = (refused: Props['refused']): string | null => {
  if (refused == null) return null
  return refused === 'none' ? 'turned down' : `turned down: ${REFUSED_FOR[refused]}`
}

/** What a screen reader says of it: all that the pad shows by shape. */
const labelOf = ({ sound, isIn, isHeard, refused, fit }: Props): string =>
  [
    sound.name,
    isIn ? 'in the pool' : null,
    isHeard ? null : 'not heard yet',
    refusedWords(refused),
    fit == null ? null : fitWordsOf('sound')[fit].toLowerCase(),
  ]
    .filter((word) => word !== null)
    .join(', ')

/** Its key, and one mark: in the pool, turned down, how it fits, or not heard yet. */
const PadHead = ({ label, isIn, isHeard, refused = null, fit = null }: Props) => (
  <span className="aud-pad-head">
    <kbd aria-hidden>{label}</kbd>
    {isIn ? <Check className="aud-pad-mark" aria-hidden /> : null}
    {refused === null ? null : <Ban className="aud-pad-mark" aria-hidden />}
    {isIn || fit === null || refused !== null ? null : <FitMark fit={fit} />}
    {isIn || isHeard ? null : <span className="aud-pad-new" aria-hidden />}
  </span>
)

/** Drawn anew only when something of its own changed, as a page of refined sounds holds a thousand and more. */
export const Pad = memo(function Pad(props: Props) {
  const { desk, sound, name, shape, isHeard, isIn, isInHand, mayChoose, sounding } = props
  const { onKeep, refused = null } = props
  const isSounding = sounding !== null && sounding.seconds > 0
  return (
    <div className="pad-place">
      <button
        type="button"
        className="aud-pad"
        data-heard={isHeard || undefined}
        data-hand={isInHand || undefined}
        data-picked={isIn || undefined}
        data-refused={refused === null ? undefined : true}
        aria-label={labelOf(props)}
        {...handsFree}
        onClick={() => desk.press(sound)}
      >
        {isSounding ? (
          <span
            key={sounding.since}
            className="aud-pad-run"
            style={{ animationDuration: `${sounding.seconds}s` }}
            aria-hidden
          />
        ) : null}
        <PadHead {...props} />
        <Outline shape={shape} />
        <span className="aud-pad-name">{name}</span>
      </button>
      {isInHand && mayChoose ? (
        <button
          type="button"
          className="pad-add"
          aria-label={isIn ? `Take ${sound.name} out of the pool` : `Put ${sound.name} in the pool`}
          title={isIn ? 'Out of the pool, V' : 'In the pool, V'}
          {...handsFree}
          onClick={onKeep}
        >
          {isIn ? <X aria-hidden /> : <Plus aria-hidden />}
        </button>
      ) : null}
    </div>
  )
})
