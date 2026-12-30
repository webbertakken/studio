import type { ChosenMusic, OpenGame, Song } from '../../../../shared/audition/auditionApi'
import type { Moment, MomentMusic } from '../../../../shared/audition/cueSheet'
import { Music, type MusicChoice } from '../../../../shared/audition/musicChoice'
import { createChoiceKeeper, nextOpen, type NotSaved, type SaveAnswer } from '../choiceKeeper'
import type { RoundPlayer } from '../round/roundPlayer'
import { songsChosenAt } from '../round/roundPlayers'
import type { DeckState, SongDeck } from './songDeck'
import { createSongSpots, type KeptSpots } from './songSpots'
import { type SongWay, SongWays } from './songWays'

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
  /** The groups that stand open though they are folded at first, by place and group. */
  readonly unfolded: readonly string[]
  /** What the person should know once: a refusal, or that something is missing. */
  readonly notice: string | null
  /** Why a choice does not stand in the studio; null once every one does. */
  readonly unsaved: NotSaved | null
}

/** The groups of songs that are no casting before the newest. */
export const SONG_GROUPS = { front: 'front', more: 'more', back: 'back', before: 'before' } as const
/** Those that stand behind one press, as long as a casting has songs in front of them. */
const FOLDED: readonly string[] = [SONG_GROUPS.more, SONG_GROUPS.before]

export type SongGroup = {
  readonly id: string
  readonly songs: readonly Song[]
  /** Whether it stands behind a press, and whether that was given. */
  readonly isFolding: boolean
  readonly isShown: boolean
}

/** What castings put at a place, by files: the newest shortlist, what was brought back, and those before it. */
export type SongBoard = {
  readonly shortlist: readonly string[]
  readonly inFront: number
  readonly back: readonly string[]
  readonly earlier: readonly { readonly id: string; readonly files: readonly string[] }[]
  /** Whether a song came of a casting, so that it is none from before. */
  readonly isCast: (file: string) => boolean
  /** Whether all castings of the place are known yet: until then nothing is said to be from before. */
  readonly isWhole: boolean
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
  readonly spots: KeptSpots
  /** What castings put at a place; null where there was none. */
  readonly board?: (place: string) => SongBoard | null
  readonly now: () => number
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

/** What plays before a place, and how it goes over into it. */
export type Before = {
  readonly place: Moment
  readonly change: MomentMusic['after'][number]
  /** The song it plays there; null while it has none. */
  readonly song: Song | null
}

/** The ways in which a song goes on under the game, and from where it was left. */
const GOES_ON: readonly SongWay[] = ['whole', 'loudest']
/** At the end of a song heard in one of these the next one follows; a seam is judged by itself. */
const FOLLOWED: readonly SongWay[] = ['whole', 'loudest', 'short']
/** A key that comes this soon after the next song began by itself means the one before it. */
const REACTION_MS = 1000

const NOTHING: ChosenMusic = { ...Music.NOTHING, revision: 0 }

const passagesOf = (song: Song, way: SongWay, from: number, before: Before | null) => {
  if (way === 'loudest') return SongWays.whole(song, SongWays.loudestOf(song) ?? 0)
  if (way === 'short') return SongWays.inShort(song)
  if (way === 'seam') return SongWays.seam(song)
  if (way === 'coming' && before !== null && before.song !== null)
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
    unfolded: [],
    notice: null,
    unsaved: null,
  }
  let songs = game.songs
  /** Songs that castings made and the page of the game does not hold, by place. */
  let made: OpenGame['songs'] = {}
  const spots = createSongSpots(world.spots)
  /** What a song that comes in from another one was asked to come from. */
  let comingFrom: Before | null = null
  /** The song that ended by itself, and when. */
  let ended: { readonly file: string; readonly at: number } | null = null
  const listeners = new Set<() => void>()

  const set = (change: Partial<MusicState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const keeper = createChoiceKeeper<MusicChoice>({
    get: () => state.choices,
    set: (change) => set(change),
    unsaved: (unsaved) => set({ unsaved }),
    after: world.after,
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

  const songAt = (place: string, file: string | null): Song | undefined =>
    songs[place]?.find((one) => one.file === file) ?? made[place]?.find((one) => one.file === file)
  const songOf = (file: string | null) => songAt(state.place, file)

  /** The songs as they stand at a place: what castings found, the newest first, then those from before any casting. */
  const groups = (place = state.place): readonly SongGroup[] => {
    const board = world.board?.(place) ?? null
    const standing = (id: string, files: readonly string[]) => ({
      id,
      songs: files.flatMap((file) => songAt(place, file) ?? []),
    })
    const cast =
      board === null
        ? []
        : [
            standing(SONG_GROUPS.front, board.shortlist.slice(0, board.inFront)),
            standing(SONG_GROUPS.more, board.shortlist.slice(board.inFront)),
            standing(SONG_GROUPS.back, board.back),
            ...board.earlier.map(({ id, files }) => standing(id, files)),
          ].filter((one) => one.songs.length > 0)
    const stands = new Set(cast.flatMap((one) => one.songs.map(({ file }) => file)))
    const before = {
      id: SONG_GROUPS.before,
      songs:
        board?.isWhole === false
          ? []
          : (songs[place] ?? []).filter(
              ({ file }) => !stands.has(file) && board?.isCast(file) !== true,
            ),
    }
    return [...cast, ...(before.songs.length > 0 ? [before] : [])].map((one) => {
      const isFolding = cast.length > 0 && FOLDED.includes(one.id)
      return {
        ...one,
        isFolding,
        isShown: !isFolding || state.unfolded.includes(`${place}/${one.id}`),
      }
    })
  }

  const songsAt = (place = state.place): readonly Song[] =>
    groups(place).flatMap((group) => group.songs)
  /** The songs whose rows are seen now, from the first to the last. */
  const rows = (): readonly Song[] =>
    groups().flatMap((group) => (group.isShown ? group.songs : []))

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
    const isUnder = state.playing !== null && GOES_ON.includes(state.playing.way) && !state.isAlone
    if (isUnder === round.get().isPlaying) return
    if (isUnder) round.toggle()
    else round.leave()
  }

  /** Remembers where the song that is heard stands. */
  const leaveSpot = () => {
    const { playing, heard } = state
    const song = songOf(heard)
    if (song !== undefined && playing?.file === heard && GOES_ON.includes(playing.way))
      spots.leave(song, deck.second())
  }

  /** Plays a song in a way; a whole one from where it was left, or from a second. */
  const hear = (song: Song, way: SongWay = 'whole', from = spots.of(song.file)) => {
    leaveSpot()
    ended = null
    set({ hand: song.file, notice: null })
    deck.play({
      file: song.file,
      way,
      passages: passagesOf(song, way, from, comingFrom),
      onLost: () => set({ notice: 'This song could not be loaded. Press it again.' }),
      onEnd: () => {
        const next = beside(1)
        if (FOLLOWED.includes(way) && next !== undefined) {
          hear(next, way)
          ended = { file: song.file, at: world.now() }
        }
        if (GOES_ON.includes(way)) spots.forget(song.file)
      },
    })
  }

  const hold = () => {
    if (state.playing === null) return
    leaveSpot()
    deck.hold()
  }

  /** The song before or after the one in hand, or the first from either end. */
  const beside = (by: 1 | -1): Song | undefined => {
    const all = rows()
    const here = all.findIndex((one) => one.file === state.hand)
    return all[here === -1 ? (by === 1 ? 0 : all.length - 1) : here + by]
  }

  /** The song that a key means: the one in hand, or the one that ended just now. */
  const meant = (): string | null =>
    ended !== null && world.now() - ended.at < REACTION_MS ? ended.file : state.hand

  /** Plays a song the way another one is heard, else whole; or holds it when it is the one that is heard. */
  const press = (file: string | undefined) => {
    const song = songOf(file ?? null)
    if (song === undefined) return
    if (state.playing?.file === song.file) hold()
    else hear(song, state.playing?.way)
  }

  /** Hears a song in one of the short ways, or holds when it is heard so. */
  const hearSo = (file: string, way: Exclude<SongWay, 'whole'>, before?: Before) => {
    const song = songOf(file)
    if (song === undefined) return
    const isHeard = state.playing?.file === file && state.playing.way === way
    hold()
    if (isHeard) return
    comingFrom = before ?? null
    hear(song, way)
  }

  /** What is played when no song is named: the one in hand, else the one that was left last, else the first. */
  const nextUp = (): string | undefined => {
    const all = rows().map(({ file }) => file)
    return state.hand ?? spots.lastOf(all) ?? all[0]
  }

  const go = (place: string) => {
    hold()
    set({ place, hand: null, notice: null })
  }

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
    groups,
    rows,
    songsAt,
    songOf,
    /** The songs that the page of the game holds at a place, however they came, by their files. */
    heldAt: (place: string): readonly string[] => (songs[place] ?? []).map(({ file }) => file),
    /** Learns songs that castings made, so that they can be heard and kept. */
    know: (place: string, come: readonly Song[]) => {
      const fresh = come.filter(({ file }) => songAt(place, file) === undefined)
      if (fresh.length === 0) return
      made = { ...made, [place]: [...(made[place] ?? []), ...fresh] }
      set({})
    },
    /** Shows a group that stands behind a press, or folds it away again. */
    fold: (group: string) => {
      const one = `${state.place}/${group}`
      const { unfolded } = state
      set({
        unfolded: unfolded.includes(one)
          ? unfolded.filter((other) => other !== one)
          : [...unfolded, one],
      })
    },
    befores,
    /** The song in hand. */
    inHand: (): Song | null => songOf(state.hand) ?? null,
    /** The second a song stands at: where it is heard, or where it was left. */
    secondOf: (file: string): number => (state.heard === file ? deck.second() : spots.of(file)),
    open: go,
    press,
    /** Plays a song on from a second. */
    goTo: (file: string, second: number) => {
      const song = songOf(file)
      if (song !== undefined) hear(song, 'whole', Math.min(second, song.seconds - 1))
    },
    hearSo,
    /** Hears the song that a play of all would take so. */
    hearHand: (way: 'short' | 'loudest') => {
      const file = nextUp()
      if (file !== undefined) hearSo(file, way)
    },
    /** Plays what comes next, and holds it again. */
    all: () => {
      if (state.playing === null) press(nextUp())
      else hold()
    },
    walk: (by: 1 | -1) => {
      const next = beside(by)
      if (next !== undefined) hear(next, state.playing?.way)
    },
    /** The place before or after this one; null past either end. */
    neighbour: (by: 1 | -1): string | null =>
      places[places.findIndex(({ id }) => id === state.place) + by]?.id ?? null,
    /** Under the game, or alone; a song that is heard plays on. */
    changeHow: () => {
      set({ isAlone: !state.isAlone })
      follow()
    },
    /** The song that a key means now. */
    meant,
    /** Puts a song in behind the others, or takes it out; `joins` the step before it when both are one press. */
    turn: (file = meant(), joins = false) => {
      if (file === null) set({ notice: 'Press a song first.' })
      else keeper.step(state.place, Music.turn(keeper.choiceAt(state.place), file), joins)
    },
    say: (notice: string) => set({ notice }),
    did: keeper.did,
    /** Settles the place and answers the next that is open, or null when it holds no song or none is left. */
    settle: (waits = (place: string) => songsAt(place).length > 0): string | null => {
      const { place, hand } = state
      if (keeper.at(place).pool.length === 0) {
        if (hand === null) {
          set({ notice: 'Keep a song first.' })
          return null
        }
        keeper.step(place, Music.turn(keeper.choiceAt(place), hand))
      }
      if (!keeper.at(place).settled) keeper.step(place, Music.settle(keeper.choiceAt(place)))
      return nextOpen(places, place, ({ id }) => !keeper.at(id).settled && waits(id))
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
