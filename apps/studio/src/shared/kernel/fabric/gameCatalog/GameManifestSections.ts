import type { GameId } from './GameId'
import type { LiveJoinSeat } from './LiveJoinSeat'

/**
 * A game manifest is one flat value: the game's id, its identity and its fabric section
 * (docs/specs/029-fabric/fabric-package.md#game-manifest). The fabric types the two sections; a host
 * adds its own fields to the same value, as minis.gg adds its listing.
 */
export type GameManifest<Course extends CourseDeclaration = CourseDeclaration> = {
  readonly id: GameId
} & GameIdentity &
  GameFabricSection<Course>

export const START_TYPES = ['allPlayersReady', 'host'] as const
/** Who starts a match: a ready check of every active player, or the room host. */
export type StartType = (typeof START_TYPES)[number]

export const AWAY_RULES = ['pauseMatch', 'playOn'] as const
/** What an expired live-match session does: pause the match for the player, or remove them and play on. */
export type AwayRule = (typeof AWAY_RULES)[number]

/**
 * Play styles (docs/specs/008-game-platform/play-styles.md): how a game's players relate to each
 * other, Regular first.
 */
export const PLAY_STYLES = ['regular', 'versus'] as const
export type PlayStyle = (typeof PLAY_STYLES)[number]

/** One format a game offers a supermix round (docs/specs/007-room/supermix.md#formats). */
export type GameFormat = {
  readonly id: string
  /** The format in the game's words: "International · 5 min". */
  readonly name: string
}

/**
 * A set of tracks a game provides: `tracks` is the match playlist; `lobby`, `endGame` and `pause`
 * are the moments' own tracks, each falling back to the match playlist; `title` names the set.
 */
export type GameMusicSet = {
  readonly title?: string
  readonly tracks: ReadonlyArray<string>
  readonly lobby?: ReadonlyArray<string>
  readonly endGame?: string
  readonly pause?: string
}

/** A game's music as its manifest declares it: `'own'` for a soundtrack driver of its own, or its tracks. */
export type GameMusicDeclaration = 'own' | GameMusicSet

/** A course as a game declares it: one lesson plan of several, offered under Learn. */
export type CourseDeclaration = {
  /** Unique within the game, `[a-z][a-zA-Z0-9]*`. */
  readonly id: string
  /** The course's player-facing name ("Nurikabe"). */
  readonly name: string
  /** The lesson's length for the Learn button. */
  readonly minutes: number
}

/** Who the game is: what every host shows of it. */
export type GameIdentity = {
  readonly name: string
  readonly description: string
  readonly shortDescription: string
  /**
   * Other names of the same game, in the order people search them; a host shows the first as an
   * alias of the name (docs/specs/024-search/game-pages.md#other-names).
   */
  readonly alsoKnownAs?: ReadonlyArray<string>
  /**
   * The game's music: the tracks it provides under `/sounds/<id>/music/`, or `'own'` for a soundtrack
   * driver of its own; absent, the host plays its own (docs/specs/014-audio/music-and-notifications.md#game-music).
   */
  readonly music?: GameMusicDeclaration
}

/**
 * What a room reads to run the game. Generic over its course type, so a host may add fields to each
 * course (minis.gg's listing adds a course's stage and scholar title).
 */
export type GameFabricSection<Course extends CourseDeclaration = CourseDeclaration> = {
  /** How many players the game seats, virtual players included. */
  readonly playerCount: { readonly min: number; readonly max: number }
  readonly startType?: StartType
  readonly liveJoinAs?: LiveJoinSeat
  readonly awayRule?: AwayRule
  /**
   * The game's lobby seats virtual players, enough to reach its minimum with one human, so a room
   * may choose it with fewer seated players than `playerCount.min` (docs/specs/007-room/game-selection.md).
   */
  readonly virtualPlayers?: boolean
  /**
   * The room's host may remove a seated human from the table; the game decides the `kicked`
   * roster input (docs/specs/007-room/host-kick.md).
   */
  readonly hostKick?: boolean
  /**
   * The game holds game variants, picked on the game variant picker
   * (docs/specs/004-interface-design/game-variant-picker.md#nothing-chosen): each lobby opens with
   * none chosen, and the room holds the start back until the game reports a choice.
   */
  readonly gameVariants?: boolean
  /**
   * The play styles the game offers, Regular first (docs/specs/008-game-platform/play-styles.md):
   * the lobby shows the style switch only when it holds both.
   */
  readonly playStyles?: ReadonlyArray<PlayStyle>
  /**
   * The formats a supermix round may name (docs/specs/007-room/supermix.md#formats), in the game's
   * order: a game with its variant and length fixed, in its own words. A game that lists them
   * declares the `formats` capability.
   */
  readonly formats?: ReadonlyArray<GameFormat>
  /** The game teaches through learn mode (docs/specs/008-game-platform/learn-mode.md). */
  readonly learnMode?: boolean
  /**
   * The table takes the game's lesson together, learners taking turns lesson by lesson
   * (docs/specs/008-game-platform/learn-mode.md#group-lessons); absent, a lesson is solo.
   */
  readonly groupLesson?: boolean
  /** Several courses, one lesson plan each (docs/specs/008-game-platform/learn-mode.md, Tracks). */
  readonly learnTracks?: ReadonlyArray<Course>
}
