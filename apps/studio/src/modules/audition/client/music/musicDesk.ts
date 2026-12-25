import type { ChosenMusic, OpenGame, Song } from '../../../../shared/audition/auditionApi'
import type { Moment, MomentMusic } from '../../../../shared/audition/cueSheet'
import { Music, type MusicChoice } from '../../../../shared/audition/musicChoice'
import { createChoiceKeeper, nextOpen, type SaveAnswer } from '../choiceKeeper'
import type { RoundPlayer } from '../round/roundPlayer'
import { songsChosenAt } from '../round/roundPlayers'
import type { DeckState, SongDeck } from './songDeck'
import { type Passage, type SongWay, SongWays } from './songWays'

/**
 * What a person does at the music of a game (docs/specs/010-audition/audition.md, Music): one place is open, one song is
 * in hand, and it is heard under a filmed round of the game or alone. The page draws what it says.
 */

export type MusicState = DeckState & {
  readonly place: string
  /** The song in hand, by its file. */
  readonly hand: string | null
  readonly choices: Readonly<Record<string, ChosenMusic>>
  /** Whether a song is heard by itself, and not under the game. */
  readonly isAlone: boolean
  /** What the person should know: a refusal, or something that was not saved. */
  readonly notice: string | null
}

/** A filmed round that plays on under a song. */
export type Backdrop = Pick<RoundPlayer, 'get' | 'listen' | 'toggle' | 'leave'>

export type MusicWorld = {
  readonly deck: SongDeck
  /** The round a place is heard in; null for one that was not filmed. */
  readonly gameAt: (place: string) => Backdrop | null
  readonly save: (place: string, choice: MusicChoice, revision: number) => Promise<SaveAnswer>
  /** The game as the studio holds it now: asked for when somebody else chose first. */
  readonly look: () => Promise<OpenGame | null>
}

/** What plays before a place, and how it goes over into it. */
export type Before = {
  readonly place: Moment
  readonly change: MomentMusic['after'][number]
  /** The song it plays there; null while it has none. */
  readonly song: Song | null
}

const NOTHING: ChosenMusic = { ...Music.NOTHING, revision: 0 }

const passagesOf = (song: Song, way: SongWay, from: number, before?: Before) => {
  if (way === 'short') return SongWays.inShort(song)
  if (way === 'seam') return SongWays.seam(song)
  if (way === 'coming' && before !== undefined && before.song !== null)
    return SongWays.coming(before.song, song, before.change)
  return SongWays.whole(song, from)
}

export type MusicDesk = ReturnType<typeof createMusicDesk>

export const createMusicDesk = (game: OpenGame, first: string, world: MusicWorld) => {
  const { deck } = world
  const places: readonly Moment[] = game.sheet?.moments.filter((one) => one.music) ?? []
  let state: MusicState = {
    ...deck.get(),
    place: first,
    hand: null,
    choices: game.music,
    isAlone: false,
    notice: null,
  }
  let songs = game.songs
  /** Where the song that was held goes on. */
  let rest: { readonly file: string; readonly at: number } | null = null
  const listeners = new Set<() => void>()

  const set = (change: Partial<MusicState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const keeper = createChoiceKeeper<MusicChoice>({
    get: () => state.choices,
    set: (change) => set(change),
    say: (notice) => set({ notice }),
    none: NOTHING,
    bare: (kept) => {
      const { revision: _, ...choice } = kept
      return choice
    },
    save: world.save,
    meanwhile: async (place) => {
      const theirs = await world.look()
      if (theirs === null) return null
      songs = theirs.songs
      return { kept: theirs.music[place] ?? NOTHING, isToSave: false }
    },
    clash: 'Somebody else chose here meanwhile. This is their choice.',
  })

  const songsAt = (place = state.place): readonly Song[] => songs[place] ?? []
  const songOf = (file: string | null): Song | undefined =>
    songsAt().find((one) => one.file === file)

  const befores = (place = state.place): readonly Before[] =>
    (places.find((one) => one.id === place)?.music?.after ?? []).flatMap((change) => {
      const own = places.find((one) => one.id === change.moment)
      if (own === undefined) return []
      const [chosen] = songsChosenAt({ songs, music: state.choices }, own.id)
      return [{ place: own, change, song: chosen ?? songsAt(own.id)[0] ?? null }]
    })

  /** The round plays on while a whole song is heard under it, and holds with the song. */
  const follow = () => {
    const round = world.gameAt(state.place)
    if (round === null) return
    const isUnder = state.playing?.way === 'whole' && !state.isAlone
    if (isUnder === round.get().isPlaying) return
    if (isUnder) round.toggle()
    else round.leave()
  }

  const hear = (song: Song, way: SongWay, passages: readonly Passage[]) => {
    rest = null
    set({ hand: song.file, notice: null })
    deck.play({
      file: song.file,
      way,
      passages,
      onLost: () => set({ notice: 'This song could not be loaded. Press it again.' }),
      onEnd: () => {
        const all = songsAt()
        const next = all[all.findIndex((one) => one.file === song.file) + 1]
        if (way === 'whole' && next !== undefined) hearWhole(next)
      },
    })
  }
  const hearWhole = (song: Song, from = 0) => hear(song, 'whole', SongWays.whole(song, from))

  const hold = () => {
    const { playing } = state
    if (playing === null) return
    rest = playing.way === 'whole' ? { file: playing.file, at: deck.second() } : null
    deck.hold()
  }

  /** Plays a song from where it was held, or holds it when it is that one that is heard whole. */
  const press = (file: string | undefined) => {
    const song = songOf(file ?? null)
    if (song === undefined) return
    if (state.playing?.file === song.file) hold()
    else hearWhole(song, rest?.file === song.file ? rest.at : 0)
  }

  const go = (place: string) => {
    hold()
    rest = null
    set({ place, hand: null, notice: null })
  }

  const turn = (file: string) =>
    keeper.step(state.place, Music.turn(keeper.choiceAt(state.place), file))

  const offs = [
    deck.listen(() => {
      set(deck.get())
      follow()
    }),
    ...new Set(places.map(({ id }) => world.gameAt(id)).filter((round) => round !== null)),
  ].map((one) =>
    typeof one === 'function'
      ? one
      : one.listen(() => {
          const { isPlaying, saying } = one.get()
          deck.duck(isPlaying && saying !== null)
        }),
  )

  return {
    places,
    listen: (told: () => void) => {
      listeners.add(told)
      return () => listeners.delete(told)
    },
    get: () => state,
    choiceAt: keeper.at,
    songsAt,
    befores,
    /** The song in hand. */
    inHand: (): Song | null => songOf(state.hand) ?? null,
    /** The second a song stands at: where it is heard, or where it was held. */
    secondOf: (file: string): number => {
      if (state.heard === file) return deck.second()
      return rest?.file === file ? rest.at : 0
    },
    open: go,
    press,
    /** Plays a song on from a second. */
    goTo: (file: string, second: number) => {
      const song = songOf(file)
      if (song !== undefined) hearWhole(song, Math.min(second, song.seconds - 1))
    },
    /** Hears a song in one of the short ways, or holds when it is heard so. */
    hearSo: (file: string, way: Exclude<SongWay, 'whole'>, before?: Before) => {
      const song = songOf(file)
      if (song === undefined) return
      const isHeard = state.playing?.file === file && state.playing.way === way
      hold()
      if (!isHeard) hear(song, way, passagesOf(song, way, 0, before))
    },
    /** Plays the song in hand, or the first one, and holds it again. */
    all: () => {
      if (state.playing === null) press(state.hand ?? songsAt()[0]?.file)
      else hold()
    },
    walk: (by: 1 | -1) => {
      const all = songsAt()
      const here = all.findIndex((one) => one.file === state.hand)
      const next = all[here === -1 ? (by === 1 ? 0 : all.length - 1) : here + by]
      if (next !== undefined) hearWhole(next)
    },
    /** Under the game, or alone; a song that is heard plays on. */
    changeHow: () => {
      set({ isAlone: !state.isAlone })
      follow()
    },
    /** Puts a song in behind the others, or takes it out. */
    turn: (file = state.hand) => {
      if (file === null) set({ notice: 'Press a song first.' })
      else turn(file)
    },
    /** Settles the place and answers the next that is open, or null when it holds no song or none is left. */
    settle: (): string | null => {
      const { place, hand } = state
      if (keeper.at(place).pool.length === 0) {
        if (hand === null) {
          set({ notice: 'Put a song in first.' })
          return null
        }
        turn(hand)
      }
      if (!keeper.at(place).settled) keeper.step(place, Music.settle(keeper.choiceAt(place)))
      return nextOpen(places, place, ({ id }) => !keeper.at(id).settled && songsAt(id).length > 0)
    },
    undo: keeper.undo,
    canUndo: keeper.canUndo,
    leave: hold,
    /** Lets go of the deck and of the rounds it listens to. */
    close: () => {
      hold()
      for (const off of offs) off()
    },
  }
}
