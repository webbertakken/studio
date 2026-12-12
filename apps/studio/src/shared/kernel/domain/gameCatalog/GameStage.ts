import { CalendarDate } from '../../fabric/calendar/CalendarDate'
import { isOneOf } from '../../fabric/patterns/isOneOf'

/**
 * A game's stage (docs/specs/008-game-platform/game-release-status.md): alpha for admins and alpha
 * testers showing previews, beta public and labelled, release public without a label.
 */
export type GameStage = 'alpha' | 'beta' | 'release'

const STAGES: ReadonlyArray<GameStage> = ['alpha', 'beta', 'release']

const LABELS: Readonly<Record<GameStage, string | null>> = {
  alpha: 'Alpha',
  beta: 'Beta',
  release: null,
}

export const GameStage = {
  /** The stages in the order a game moves through them. */
  all: STAGES,

  is: (value: unknown): value is GameStage => isOneOf(STAGES, value),

  /** Everyone may see and play a public game; an alpha game needs alpha access and previews. */
  isPublic: (stage: GameStage): boolean => stage !== 'alpha',

  /** The badge a game carries at this stage; none once released. */
  label: (stage: GameStage): string | null => LABELS[stage],

  /** A `stageSince` is an ISO calendar date, `YYYY-MM-DD`, that exists. */
  isSinceDate: (value: string): boolean => CalendarDate.isDay(value),
} as const
