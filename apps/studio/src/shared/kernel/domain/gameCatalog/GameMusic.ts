import { Codec } from '../../fabric/codec/combinators'
import type { Decoder } from '../../fabric/codec/Decoder'
import type { GameId } from '../../fabric/gameCatalog/GameId'
import type { GameMusicDeclaration } from '../../fabric/gameCatalog/GameManifestSections'

/**
 * Every game has music (docs/specs/014-audio/music-and-notifications.md#game-music): the tracks
 * it provides, its own soundtrack driver, or the platform's tavern playlist by default.
 */

/** Where a game is, for its music: its lobby, a match, the end of a game, or a pause. */
export type MusicMoment = 'lobby' | 'match' | 'endGame' | 'pause'

/** A folder of tracks to play, one random track after another. */
export type GameMusicPlaylist = { readonly folder: string; readonly tracks: ReadonlyArray<string> }

/** What plays behind a game; a provided set carries each moment's tracks, resolved. */
export type GameMusicSource =
  | { readonly kind: 'tavern' }
  | { readonly kind: 'own' }
  | {
      readonly kind: 'playlist'
      readonly folder: string
      readonly title: string | null
      /** The match playlist. */
      readonly tracks: ReadonlyArray<string>
      readonly lobby: ReadonlyArray<string>
      readonly endGame: ReadonlyArray<string>
      readonly pause: ReadonlyArray<string>
    }

/** The level ducked platform music plays at, of its volume. Safe range 0.2 to 0.5. */
export const MUSIC_DUCK_LEVEL = 0.3
/** How long the platform's music fades in and out, in ms. */
export const GAME_MUSIC_FADE_MS = 1_000

/** Where a game's provided tracks live: `<folder>/<track>.mp3`. */
const gameMusicFolder = (gameId: GameId): string => `/sounds/${gameId}/music`

/** A catalogue entry's music: `'own'`, or the tracks it provides. */
export const decodeGameMusicDeclaration: Decoder<GameMusicDeclaration> = Codec.union(
  Codec.literal('own'),
  Codec.object({
    title: Codec.optional(Codec.string),
    tracks: Codec.array(Codec.string),
    lobby: Codec.optional(Codec.array(Codec.string)),
    endGame: Codec.optional(Codec.string),
    pause: Codec.optional(Codec.string),
  }),
)

export const GameMusic = {
  /** A catalog entry's music: its tracks, its own driver, else the tavern playlist. */
  of: (entry: { readonly id: GameId; readonly music?: GameMusicDeclaration }): GameMusicSource => {
    const { music } = entry
    if (music === 'own') return { kind: 'own' }
    if (music && music.tracks.length > 0) {
      const { tracks } = music
      const own = (moment: ReadonlyArray<string> | undefined) =>
        moment && moment.length > 0 ? moment : tracks
      return {
        kind: 'playlist',
        folder: gameMusicFolder(entry.id),
        title: music.title ?? null,
        tracks,
        lobby: own(music.lobby),
        endGame: own(music.endGame === undefined ? undefined : [music.endGame]),
        pause: own(music.pause === undefined ? undefined : [music.pause]),
      }
    }
    return { kind: 'tavern' }
  },

  /** The tracks a provided set plays at a moment; null for the tavern playlist or a game's own. */
  playlistFor: (source: GameMusicSource, moment: MusicMoment): GameMusicPlaylist | null => {
    if (source.kind !== 'playlist') return null
    const tracks = moment === 'match' ? source.tracks : source[moment]
    return { folder: source.folder, tracks }
  },

  /** Every track a declaration names, once each: what the audit expects a file for. */
  allTracks: (music: GameMusicDeclaration): ReadonlyArray<string> => {
    if (music === 'own') return []
    const named = [...music.tracks, ...(music.lobby ?? [])]
    if (music.endGame !== undefined) named.push(music.endGame)
    if (music.pause !== undefined) named.push(music.pause)
    return [...new Set(named)]
  },

  folder: gameMusicFolder,

  /**
   * The name a track is known by, from its title or its file (`Poker Lounge.mp3` is
   * `poker-lounge`): what `yarn music:prepare` saves it as and the catalog lists.
   */
  trackName: (titleOrFile: string): string =>
    (titleOrFile.split('/').at(-1) ?? titleOrFile)
      .trim()
      .replace(/\.(wav|mp3|flac|aiff?|ogg|m4a)$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),

  /** The platform music's volume while a game needs focus, or as set otherwise. */
  duckedVolume: (volume: number, ducked: boolean): number =>
    ducked ? volume * MUSIC_DUCK_LEVEL : volume,
} as const
