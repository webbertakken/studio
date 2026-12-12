/**
 * Content sets (docs/specs/015-studio/content-sets.md): one piece of game content the studio
 * authors and the players judge, whatever the game. The lifecycle, the verdicts and the provenance
 * are shared; what the content is (the payload) belongs to its game's content type.
 */

import type { PlayerUid } from '../../fabric/player/PlayerUid'
import type { ContentProvenance } from './ContentProvenance'

/**
 * Where a content set is in its lifecycle.
 *
 * - `draft`     being authored; never served.
 * - `inReview`  its author marked it done; it waits for an admin.
 * - `testing`   served to players, collecting verdicts in its testing run.
 * - `live`      promoted to the live pool.
 * - `retired`   taken out of rotation by a person; never served; waits in the retired queue.
 * - `archived`  a retired set an admin confirmed; never served; it only goes back to draft.
 * - `discarded` taken out of testing on its stars; waits in the discard queue.
 * - `flagged`   taken out of rotation by players' flags; waits in the family-friendly queue.
 */
export type ContentSetStatus =
  | 'draft'
  | 'inReview'
  | 'testing'
  | 'live'
  | 'retired'
  | 'archived'
  | 'discarded'
  | 'flagged'

/** The statuses served to players and rated by them. */
export type ServableStatus = Extract<ContentSetStatus, 'testing' | 'live'>

/**
 * Who asks for a move. `creator` and `admin` are people (or agents acting for them); `system` is the
 * verdict pipeline, which moves a set on its verdicts alone.
 */
export type ContentActorRole = 'creator' | 'admin' | 'system'

/** The lifecycle every content set shares; a game's set type adds its payload to it. */
export type ContentSet<TEditModel extends string = string> = {
  readonly id: string
  readonly title: string
  readonly status: ContentSetStatus
  /** A reviewer verified it family friendly: flags no longer move it. */
  readonly familyFriendlyVerified: boolean
  /** The status a set in the family-friendly queue was flagged from; null outside the queue. */
  readonly flaggedFrom: ServableStatus | null
  /** When the current testing run began (ISO); only its verdicts count. Null before any run. */
  readonly testingSince: string | null
  /** Where the content came from; null until recorded. The credit line is derived from it. */
  readonly provenance: ContentProvenance<TEditModel> | null
  readonly createdBy: string
  readonly createdAt: string
  readonly updatedAt: string
}

/**
 * A set's latest status change, kept on the set (docs/specs/015-studio/agent-access.md). The studio
 * names its actor kinds (`TActorKind`).
 */
export type ContentStatusNote<TActorKind extends string = string> = {
  readonly from: ContentSetStatus
  readonly to: ContentSetStatus
  readonly reason: string | null
  readonly actorKind: TActorKind
  readonly actorLabel: string
  readonly at: string
}

/** A player's quality verdict: 1 to 5 stars. */
export type VerdictQuality = 1 | 2 | 3 | 4 | 5

/** A player's difficulty verdict: 1 (easiest) to 7 (hardest), absolute for the content. */
export type VerdictDifficulty = 1 | 2 | 3 | 4 | 5 | 6 | 7

/** The band a difficulty level falls in: easy 1-2, medium 3-5, hard 6-7. */
export type DifficultyBand = 'easy' | 'medium' | 'hard'

/** What a player chose on one showing: the stars, then optionally the difficulty and the flag. */
export type VerdictChoice = {
  readonly quality: VerdictQuality
  readonly difficulty: VerdictDifficulty | null
  readonly notFamilyFriendly: boolean
}

/**
 * One stored verdict, keyed by its showing (`id`, `Verdict.showingKey`). The showing's context and
 * the player's outcome on it are the game's; `TOutcome` types the outcome, which the shared code
 * never reads. A verdict kept from before showings existed has no context (match, round and outcome
 * null) and possibly no stars.
 */
export type Verdict<TOutcome = unknown> = {
  readonly id: string
  readonly contentSetId: string
  readonly uid: PlayerUid
  readonly matchId: string | null
  readonly roundNumber: number | null
  readonly roundDurationMs: number | null
  readonly outcome: TOutcome | null
  readonly quality: VerdictQuality | null
  readonly difficulty: VerdictDifficulty | null
  readonly notFamilyFriendly: boolean
  /**
   * A named flag's name (content-sets.md#named-flags): `familyFriendly` also sets `notFamilyFriendly`;
   * null on every verdict that is no named flag.
   */
  readonly flagName: string | null
  /** When the studio stored the verdict (ISO). */
  readonly ratedAt: string
}

/** A set's verdicts summed over its current testing run. */
export type VerdictSummary = {
  /** Verdicts in the run. */
  readonly count: number
  readonly quality: {
    /** Verdicts with stars. */
    readonly count: number
    /** Mean stars, 0 when there are none. */
    readonly average: number
    readonly distribution: Readonly<Record<VerdictQuality, number>>
  }
  readonly difficulty: {
    /** Verdicts with a difficulty. */
    readonly count: number
    /** Mean difficulty, 0 when there are none. */
    readonly average: number
    /** The rounded mean, null before the first difficulty vote. */
    readonly level: VerdictDifficulty | null
    readonly band: DifficultyBand | null
  }
  /** Players who flagged the set "not family friendly", each once. */
  readonly notFamilyFriendlyCount: number
  /**
   * Players who gave each other named flag, each once; a name nobody gave is absent. The
   * family-friendly count is `notFamilyFriendlyCount` (content-sets.md#named-flags).
   */
  readonly flagsByName: Readonly<Record<string, number>>
  /** Plays in the run, as the game reports its showings (a plays-based promote counts them). */
  readonly plays: number
}
