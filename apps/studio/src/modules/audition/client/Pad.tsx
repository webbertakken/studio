import { Check, Plus, X } from 'lucide-react'
import { memo } from 'react'
import { handsFree } from './handsFree'
import type { DeskState, SoundsDesk, StandingSound } from './soundsDesk'

/** One sound as a pad: its key, its outline and its name; it says by shape whether it was heard and whether it is in. */

const BAR = 3
const GAP = 1.5
const HEIGHT = 32
const LEAST_BAR = 2

const Outline = ({ shape }: { readonly shape: readonly number[] }) => (
  <svg
    className="aud-outline"
    viewBox={`0 0 ${Math.max(1, shape.length * (BAR + GAP) - GAP)} ${HEIGHT}`}
    preserveAspectRatio="none"
    aria-hidden
  >
    {shape.map((size, index) => {
      const height = Math.max(LEAST_BAR, size * HEIGHT)
      return (
        <rect
          key={index}
          x={index * (BAR + GAP)}
          y={(HEIGHT - height) / 2}
          width={BAR}
          height={height}
          rx={1.5}
        />
      )
    })}
  </svg>
)

type Props = {
  readonly desk: Pick<SoundsDesk, 'press' | 'pool'>
  readonly sound: StandingSound
  readonly name: string
  readonly label: string | null
  readonly shape: readonly number[]
  readonly isHeard: boolean
  readonly isIn: boolean
  readonly isInHand: boolean
  readonly mayChoose: boolean
  /** What is heard now, when it is this sound; else null. */
  readonly sounding: DeskState['sounding']
}

/** Drawn anew only when something of its own changed, as a page of refined sounds holds a thousand and more. */
export const Pad = memo(function Pad(props: Props) {
  const { desk, sound, name, label, shape, isHeard, isIn, isInHand, mayChoose, sounding } = props
  const isSounding = sounding !== null && sounding.seconds > 0
  return (
    <div className="pad-place">
      <button
        type="button"
        className="aud-pad"
        data-heard={isHeard || undefined}
        data-hand={isInHand || undefined}
        data-picked={isIn || undefined}
        aria-label={[sound.name, isIn ? 'in the pool' : null, isHeard ? null : 'not heard yet']
          .filter((word) => word !== null)
          .join(', ')}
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
        <span className="aud-pad-head">
          <kbd aria-hidden>{label}</kbd>
          {isIn ? <Check className="aud-pad-mark" aria-hidden /> : null}
          {isIn || isHeard ? null : <span className="aud-pad-new" aria-hidden />}
        </span>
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
          onClick={desk.pool}
        >
          {isIn ? <X aria-hidden /> : <Plus aria-hidden />}
        </button>
      ) : null}
    </div>
  )
})
