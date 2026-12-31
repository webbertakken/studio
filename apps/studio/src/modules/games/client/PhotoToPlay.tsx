import { type KeyboardEvent, type MouseEvent, useState } from 'react'
import type { Play } from '../../../shared/games/gamesApi'
import type { Playing, Side, Spot } from './playing'

/** One of the two pictures to play on: pressed where something differs, or steered by the arrow keys. */

const STEP = 2
const BIG_STEP = 10
const MOVES: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

const within = (value: number): number => Math.min(100, Math.max(0, value))
const at = ({ x, y }: Spot) => ({ left: `${x}%`, top: `${y}%` })

type Props = {
  readonly side: Side
  readonly name: string
  readonly url: string
  readonly play: Play
  readonly playing: Playing
  /** The place that a hint is at now. */
  readonly hinted: number | null
  /** Where the last press on this picture found nothing. */
  readonly missed: Spot | null
  readonly describedBy: string
  readonly onPress: (side: Side, spot: Spot) => void
}

export const PhotoToPlay = ({
  side,
  name,
  url,
  play,
  playing,
  hinted,
  missed,
  describedBy,
  onPress,
}: Props) => {
  const [cross, setCross] = useState<Spot | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const steer = (event: KeyboardEvent) => {
    const move = MOVES[event.key]
    if (!move || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    const by = event.shiftKey ? BIG_STEP : STEP
    setCross((from) =>
      from === null
        ? { x: 50, y: 50 }
        : { x: within(from.x + move[0] * by), y: within(from.y + move[1] * by * play.ratio) },
    )
  }
  const press = ({ clientX, clientY, detail, currentTarget }: MouseEvent) => {
    // A press by Enter or Space has no place of its own: it is where the cross stands.
    if (detail === 0) {
      if (cross) onPress(side, cross)
      else setCross({ x: 50, y: 50 })
      return
    }
    const box = currentTarget.getBoundingClientRect()
    setCross(null)
    onPress(side, {
      x: within(((clientX - box.left) / box.width) * 100),
      y: within(((clientY - box.top) / box.height) * 100),
    })
  }
  return (
    <figure className="gm-photo">
      <figcaption className="type-label quiet">{name}</figcaption>
      <button
        type="button"
        className="gm-photo-press"
        style={{ aspectRatio: play.ratio }}
        aria-label={`${name} photo`}
        aria-describedby={describedBy}
        onKeyDown={steer}
        onClick={press}
      >
        <img src={url} alt="" draggable={false} onError={() => setBroken(url)} />
        {play.rings.map(([x, y, r], place) => {
          const isFound = playing.found[place] !== null
          const state = isFound
            ? 'found'
            : playing.isShown
              ? 'shown'
              : hinted === place
                ? 'hint'
                : null
          return state === null ? null : (
            <span
              key={`${x}-${y}`}
              className="gm-ring"
              data-state={state}
              style={{ ...at({ x, y }), width: `${r * (state === 'hint' ? 3.4 : 2)}%` }}
            />
          )
        })}
        {playing.wrong.map(([on, x, y]) =>
          on === side ? (
            <span key={`${x}-${y}`} className="gm-mark" data-kind="wrong" style={at({ x, y })} />
          ) : null,
        )}
        {missed ? (
          <span
            key={`${missed.x}-${missed.y}`}
            className="gm-mark"
            data-kind="missed"
            style={at(missed)}
          />
        ) : null}
        {cross ? <span className="gm-cross" style={at(cross)} /> : null}
        {broken === url ? (
          <span className="gm-photo-broken">
            This photo did not load. Close it and open it again.
          </span>
        ) : null}
      </button>
    </figure>
  )
}
