import type { Answered, ShownLine } from '../../../shared/games/gamesApi'
import { ANSWERED_WORDS } from './answering'
import { RATING_WORDS } from './boardWords'

/** How many there are at every part of a line (docs/specs/011-games/games.md, The funnel). */

const whole = new Intl.NumberFormat('en-GB')

type Shown = {
  readonly id: string
  readonly name: string
  readonly count: number
  readonly says?: string | undefined
  /** What is gone through from here: what is ready to play, or what was answered so or not yet. */
  readonly opens?: Opens
}
export type Opens = 'plays' | Answered

/** What the press on a count says; the two that wait for the reader stand out. */
const PRESS_WORDS = {
  plays: 'Play',
  not: 'Answer',
  yes: 'Look',
  no: 'Look',
} as const satisfies Record<Opens, string>
const isForReader = (opens: Opens | undefined) => opens === 'plays' || opens === 'not'

/** The parts as the game told them, with the reader's own behind the one that can be played. */
const toldParts = ({ funnel = [], plays }: Pick<ShownLine, 'funnel' | 'plays'>) =>
  funnel.flatMap((part): readonly Shown[] => {
    if (!part.plays || !plays) return [part]
    const rated = (['good', 'so-so', 'bad'] as const)
      .filter((one) => plays.rated[one] > 0)
      .map((one) => `${plays.rated[one]} ${RATING_WORDS[one].toLowerCase()}`)
    return [
      part,
      { id: 'ready', name: 'Ready to play', count: plays.ready, opens: 'plays' },
      {
        id: 'judged',
        name: 'Judged by you',
        count: plays.judged,
        ...(rated.length > 0 && { says: rated.join(', ') }),
      },
    ]
  })

/** What the line asks of a person, and what was answered. */
const askedParts = (asks: ShownLine['asks']): readonly Shown[] =>
  asks === null
    ? []
    : (
        [
          ['not', asks.waits],
          ['yes', asks.yes],
          ['no', asks.no],
        ] as const
      ).map(([opens, count]) => ({
        id: `answered-${opens}`,
        name: ANSWERED_WORDS[opens],
        count,
        opens,
      }))

export const Funnel = ({
  line,
  isBusy,
  onOpen,
}: {
  readonly line: Pick<ShownLine, 'funnel' | 'plays' | 'asks'>
  readonly isBusy: boolean
  /** Opens the first of them. */
  readonly onOpen: (opens: Opens) => void
}) => {
  const parts = [...toldParts(line), ...askedParts(line.asks)]
  if (parts.length === 0) return null
  return (
    <ol className="gm-funnel" aria-label="How many there are at each part">
      {parts.map(({ id, name, count, says, opens }) => (
        <li key={id} data-ready={isForReader(opens) || undefined}>
          <span className="gm-part-count">{whole.format(count)}</span>
          <span className="gm-part-name">{name}</span>
          {says === undefined ? null : <span className="gm-part-says">{says}</span>}
          {opens && count > 0 ? (
            <button
              type="button"
              className="gm-part-press"
              aria-label={isForReader(opens) ? undefined : `${PRESS_WORDS[opens]}: ${name}`}
              disabled={isBusy}
              onClick={() => onOpen(opens)}
            >
              {PRESS_WORDS[opens]}
            </button>
          ) : null}
        </li>
      ))}
    </ol>
  )
}
