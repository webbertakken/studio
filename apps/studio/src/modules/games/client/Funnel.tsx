import type { ShownLine } from '../../../shared/games/gamesApi'
import { RATING_WORDS } from './boardWords'

/** How many there are at every part of a line (docs/specs/011-games/games.md, The funnel). */

const whole = new Intl.NumberFormat('en-GB')

type Shown = {
  readonly id: string
  readonly name: string
  readonly count: number
  readonly says?: string | undefined
  readonly isReady?: true
}

/** The parts as the game told them, with the reader's own behind the one that can be played. */
export const partsOf = ({ funnel = [], plays }: Pick<ShownLine, 'funnel' | 'plays'>) =>
  funnel.flatMap((part): readonly Shown[] => {
    if (!part.plays || !plays) return [part]
    const rated = (['good', 'so-so', 'bad'] as const)
      .filter((one) => plays.rated[one] > 0)
      .map((one) => `${plays.rated[one]} ${RATING_WORDS[one].toLowerCase()}`)
    return [
      part,
      { id: 'ready', name: 'Ready to play', count: plays.ready, isReady: true },
      {
        id: 'judged',
        name: 'Judged by you',
        count: plays.judged,
        ...(rated.length > 0 && { says: rated.join(', ') }),
      },
    ]
  })

export const Funnel = ({
  line,
  isBusy,
  onPlay,
}: {
  readonly line: Pick<ShownLine, 'funnel' | 'plays'>
  readonly isBusy: boolean
  /** Opens the first that is ready. */
  readonly onPlay: () => void
}) => {
  const parts = partsOf(line)
  if (parts.length === 0) return null
  return (
    <ol className="gm-funnel" aria-label="How many there are at each part">
      {parts.map(({ id, name, count, says, isReady }) => (
        <li key={id} data-ready={isReady}>
          <span className="gm-part-count">{whole.format(count)}</span>
          <span className="gm-part-name">{name}</span>
          {says === undefined ? null : <span className="gm-part-says">{says}</span>}
          {isReady && count > 0 ? (
            <button type="button" className="gm-part-play" disabled={isBusy} onClick={onPlay}>
              Play
            </button>
          ) : null}
        </li>
      ))}
    </ol>
  )
}
