import type { Song } from '../../../../shared/audition/auditionApi'
import { Heard } from '../../../../shared/audition/ear/heard'
import type { StandingLine } from '../../../../shared/audition/scriptChoice'
import type { PooledSound } from '../../../../shared/audition/soundChoice'
import {
  type Hit,
  type Lane,
  LINE_LANGUAGE,
  type Measured,
  type Round,
  RoundPlan,
  type Said,
} from './roundPlan'

/**
 * Plays a round of the game with everything in it (docs/specs/010-audition/audition.md, The round). The film is the
 * clock: each sound is laid a little ahead of its place, so that it is heard on time however the page is drawn.
 */

export const CHANNELS = ['sounds', 'narrator', 'music'] as const
export type Channel = (typeof CHANNELS)[number]

/** A sound that is laid in the round: when it begins, from where in it, and how long it is heard. */
export type Laid = {
  readonly url: string
  readonly channel: Channel
  readonly semitones: number
  readonly stretch: number
  readonly gain: number
  /** Seconds from now until it begins. */
  readonly after: number
  /** The second of the sound it begins at. */
  readonly from: number
  /** How long it is heard, in seconds; none to its end. */
  readonly lasts?: number
  readonly loops: boolean
}

export type RoundEars = {
  /** Fetches, decodes and measures a sound; null when it cannot be had. */
  readonly ready: (url: string) => Promise<Measured | null>
  /** Called within the press that asks for sound, as a browser lets nothing be heard before one. */
  readonly wake: () => void
  readonly lay: (sound: Laid) => void
  /** Ends what is heard of one voice, or of all. */
  readonly hush: (channel?: Channel) => void
  readonly open: (channel: Channel, isOpen: boolean) => void
  /** Plays the music lower while the narrator speaks. */
  readonly duck: (isOn: boolean) => void
}

export type RoundFilm = Pick<HTMLVideoElement, 'currentTime' | 'seeking' | 'ended' | 'pause'> & {
  readonly play: () => Promise<unknown>
}

export type RoundSong = Pick<Song, 'file' | 'title' | 'model' | 'level'>

/** A song as it is heard in the round; `model` is what made it, null for the game's own. */
type PlayedSong = {
  readonly file: string
  readonly title: string
  readonly model: string | null
  readonly gain: number
}

export type RoundWorld = {
  readonly ears: RoundEars
  /** Where a file of the game is; null for one it never sent. */
  readonly urlOf: (file: string) => string | null
  /** What was chosen for a moment, as it stands now. */
  readonly poolAt: (moment: string) => readonly PooledSound[]
  /** The songs that were chosen for a place, in the order they play. */
  readonly songsAt: (moment: string) => readonly RoundSong[]
  /** Whether it begins anew at its end, for as long as it is needed. */
  readonly loops?: boolean
  /** A line as it stands now, with what was written and said anew; null when the game has it no more. */
  readonly lineAt: (moment: string, line: string) => StandingLine | null
  /** Calls back at the next frame; answers how to call it off. */
  readonly frame: (run: () => void) => () => void
}

type HeardPlace = { readonly id: number; readonly moment: string; readonly hit: Hit }

export type RoundState = {
  /** Whether every sound has arrived, or was found missing. */
  readonly isReady: boolean
  readonly isPlaying: boolean
  /** Whether the round is heard as the game sounds today, and not as it was chosen. */
  readonly isToday: boolean
  /** The second it stands at, or began to play from. */
  readonly at: number
  /** The moment the person took, over the one that is heard. */
  readonly picked: string | null
  readonly heard: readonly HeardPlace[]
  readonly saying: Said | null
  readonly off: ReadonlySet<Channel>
}

/** How far ahead of its place a sound is laid, in seconds. */
const AHEAD = 0.12
/** A place this long past is left out: the page was away. */
const LATE = 0.15
/** One place by itself: a little before it, until it has been heard. */
const STEP = { before: 0.12, after: 0.55 } as const
const END = 0.05
const LINE_LINGERS = 0.3
const LINE_SECONDS = 2
const JUST_BEFORE = 1e-6
const PLACES_KEPT = 6
const AS_IT_IS = { semitones: 0, stretch: 1 } as const

/** A place of the round with the file that is heard at it. */
type Placed = Omit<Laid, 'url' | 'after' | 'from' | 'lasts'> & {
  readonly file: string
  readonly hit: Hit
  /** The second something else ends it; null for a sound that ends by itself. */
  readonly ends: number | null
}

/** What is heard of a line on one side: its recording and the words that recording says. */
type Spoken = { readonly file: string; readonly words: string }

const todayOf = ({ line }: Said): Spoken | null => {
  const file = line.now?.[LINE_LANGUAGE]
  return file === undefined ? null : { file, words: line.words[LINE_LANGUAGE] ?? '' }
}

export type RoundPlayer = ReturnType<typeof createRoundPlayer>

export const createRoundPlayer = (round: Round, world: RoundWorld) => {
  let state: RoundState = {
    isReady: false,
    isPlaying: false,
    isToday: false,
    at: 0,
    picked: null,
    heard: [],
    saying: null,
    off: new Set(),
  }
  let film: RoundFilm | null = null
  let known: ReadonlyMap<string, Measured | null> = new Map()
  /** What was laid and what was heard, up to these seconds. */
  let laidTo = 0
  let heardTo = 0
  let isTakenUp = false
  /** Where to hold again, when one place is played by itself. */
  let until: number | null = null
  /** The place a step went to last, as steps go from place to place and not from second to second. */
  let stepped: number | null = null
  let count = 0
  let callOff: (() => void) | null = null
  const listeners = new Set<() => void>()
  const places = RoundPlan.placesOf(round)

  const set = (change: Partial<RoundState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const measured = (file: string): Measured | null => known.get(file) ?? null
  const poolOf = (moment: string) => (state.isToday ? [] : world.poolAt(moment))

  /** A line as it was said again; today's while it has no new voice, and nothing for one that is never said. */
  const chosenOf = (said: Said): Spoken | null => {
    const line = world.lineAt(said.hit.moment, said.line.id)
    if (line === null) return todayOf(said)
    if (line.isOut) return null
    const file = line.voices[LINE_LANGUAGE]
    return file === undefined ? todayOf(said) : { file, words: line.words[LINE_LANGUAGE] ?? '' }
  }
  const spokenIn = (said: Said): Spoken | null => (state.isToday ? todayOf(said) : chosenOf(said))
  const isAnew = (said: Said): boolean => chosenOf(said)?.file !== todayOf(said)?.file

  const lineAt = (said: Said): Placed | null => {
    const spoken = spokenIn(said)
    const { hit } = said
    return spoken === null
      ? null
      : {
          file: spoken.file,
          channel: 'narrator',
          hit,
          ...AS_IT_IS,
          gain: hit.gain,
          loops: false,
          ends: null,
        }
  }

  /** The songs of a place on one side: today's while nothing is chosen. */
  const songsOf = ({ moment }: Lane, isToday: boolean): readonly PlayedSong[] => {
    const chosenSongs = isToday ? [] : world.songsAt(moment.id)
    return chosenSongs.length > 0
      ? chosenSongs.map((song) => ({ ...song, gain: Heard.songGainOf(song) }))
      : (moment.music?.now ?? []).map(({ src, title }) => ({
          file: src,
          title,
          model: null,
          gain: 1,
        }))
  }

  /** Every file the round may be heard with, on either side. Of the songs only those it has a place for. */
  const files = (): readonly string[] => [
    ...new Set([
      ...round.sounds.flatMap(({ moment }) => [
        ...(moment.sound?.now ?? []).map((one) => one.src),
        ...world.poolAt(moment.id).map((one) => one.take),
      ]),
      ...round.lines.flatMap((said) =>
        [todayOf(said), chosenOf(said)].flatMap((spoken) => spoken?.file ?? []),
      ),
      ...round.songs.flatMap((place) =>
        [true, false].flatMap((isToday) =>
          songsOf(place, isToday)
            .slice(0, place.hits.length)
            .map((one) => one.file),
        ),
      ),
    ]),
  ]

  /** Lays a sound from a second of the round on, past its beginning when that lies behind. */
  const lay = ({ file, hit, ends, ...how }: Placed, now: number) => {
    const url = world.urlOf(file)
    if (url === null || measured(file) === null) return
    const start = Math.max(now, hit.at)
    world.ears.lay({
      ...how,
      url,
      after: start - now,
      from: start - hit.at,
      ...(ends === null ? {} : { lasts: ends - start }),
    })
  }

  const soundAt = (lane: Lane, turn: number, hit: Hit): Placed | null => {
    const sound = RoundPlan.soundOf(lane, turn, poolOf(lane.moment.id), measured)
    const loops = lane.moment.sound?.loop ?? false
    return sound === null
      ? null
      : { ...sound, channel: 'sounds', hit, loops, ends: hit.until ?? null }
  }

  /** A song plays until the next one, or to the end of the round. */
  const songAt = (lane: Lane, turn: number, hit: Hit): Placed | null => {
    const songs = songsOf(lane, state.isToday)
    const song = songs[turn % Math.max(1, songs.length)]
    const begins = round.songs.flatMap(({ hits }) => hits.map((one) => one.at))
    const next = Math.min(round.seconds, ...begins.filter((at) => at > hit.at))
    return song === undefined
      ? null
      : {
          file: song.file,
          channel: 'music',
          hit,
          ...AS_IT_IS,
          gain: hit.gain * song.gain,
          loops: lane.moment.music?.loop ?? false,
          ends: hit.until ?? next,
        }
  }

  /** What one voice has at the places that are meant. */
  const placed = (channel: Channel, isMeant: (hit: Hit) => boolean): readonly Placed[] => {
    const inLanes = (
      lanes: readonly Lane[],
      read: (lane: Lane, turn: number, hit: Hit) => Placed | null,
    ) =>
      lanes.flatMap((lane) =>
        lane.hits.flatMap((hit, turn) => (isMeant(hit) ? (read(lane, turn, hit) ?? []) : [])),
      )
    if (channel === 'sounds') return inLanes(round.sounds, soundAt)
    if (channel === 'music') return inLanes(round.songs, songAt)
    return round.lines.flatMap((said) => (isMeant(said.hit) ? (lineAt(said) ?? []) : []))
  }

  /** A short sound that lies behind is not begun again; a line, a song and a held sound go on where they are. */
  const goesOn = ({ file, channel, ends, hit }: Placed, now: number): boolean =>
    ends === null
      ? channel !== 'sounds' && now < hit.at + (measured(file)?.seconds ?? 0)
      : now < ends

  /** Takes up what began before a second and still sounds now. */
  const takeUp = (channel: Channel, before: number, now: number) => {
    for (const one of placed(channel, ({ at }) => at < before)) if (goesOn(one, now)) lay(one, now)
  }

  /** Lays what begins in a stretch of the round. */
  const layBetween = (channel: Channel, from: number, to: number, now: number) => {
    const isMeant = ({ at }: Hit) => at >= from && at < to && at > now - LATE
    for (const one of placed(channel, isMeant)) lay(one, Math.min(now, one.hit.at))
  }

  const sayingAt = (now: number): Said | null =>
    round.lines.findLast((said) => {
      const seconds = measured(spokenIn(said)?.file ?? '')?.seconds
      return (
        seconds !== undefined && said.hit.at <= now && now < said.hit.at + seconds + LINE_LINGERS
      )
    }) ?? null

  const tell = (now: number) => {
    const passed = places
      .filter(({ hit }) => hit.at > heardTo && hit.at <= now)
      .map(({ moment, hit }) => ({ id: (count += 1), moment: moment.id, hit }))
    const saying = sayingAt(now)
    if (passed.length > 0 || saying !== state.saying)
      set({ heard: [...state.heard, ...passed].slice(-PLACES_KEPT), saying })
    world.ears.duck(saying !== null && !state.off.has('narrator'))
    heardTo = Math.max(heardTo, now)
  }

  const hold = (at = film?.currentTime ?? state.at) => {
    callOff?.()
    callOff = null
    until = null
    if (!state.isPlaying) return
    film?.pause()
    world.ears.hush()
    set({ isPlaying: false, at })
  }

  const tick = () => {
    callOff = null
    if (film === null || !state.isPlaying) return
    const now = film.currentTime
    if (!film.seeking) {
      const to = Math.max(laidTo, now + AHEAD)
      for (const channel of CHANNELS) {
        if (!isTakenUp) takeUp(channel, laidTo, now)
        layBetween(channel, laidTo, to, now)
      }
      isTakenUp = true
      laidTo = to
      tell(now)
      if (film.ended || now >= round.seconds - END) {
        if (world.loops) {
          start(0)
          return
        }
        hold(0)
        film.currentTime = 0
        return
      }
      if (until !== null && now >= until) {
        hold(now)
        return
      }
    }
    callOff = world.frame(tick)
  }

  /** Begins once the film and every sound are there. */
  const begin = () => {
    if (film === null || !state.isPlaying || !state.isReady) return
    world.ears.hush()
    laidTo = state.at
    heardTo = state.at - JUST_BEFORE
    isTakenUp = false
    if (Math.abs(film.currentTime - state.at) > 0.001) film.currentTime = state.at
    film.play().catch(() => hold())
    callOff?.()
    callOff = world.frame(tick)
  }

  const start = (at: number, change: Partial<RoundState> = {}) => {
    const from = at >= round.seconds - END ? 0 : Math.max(0, at)
    world.ears.wake()
    set({ isPlaying: true, at: from, heard: [], saying: null, ...change })
    begin()
  }

  /** The moment to step into: the one the person took, or else the one heard last. */
  const here = (): string | null => state.picked ?? state.heard.at(-1)?.moment ?? null

  return {
    round,
    listen: (told: () => void) => {
      listeners.add(told)
      return () => listeners.delete(told)
    },
    get: () => state,
    /** The second it is at now, between two tellings. */
    second: (): number => (state.isPlaying && film !== null ? film.currentTime : state.at),
    here,

    /** Fetches every sound of the round; one that was fetched before is at hand. */
    open: async (): Promise<void> => {
      set({ isReady: false })
      const arrived = await Promise.all(
        files().map(async (file) => {
          const url = world.urlOf(file)
          return [file, url === null ? null : await world.ears.ready(url)] as const
        }),
      )
      known = new Map(arrived)
      set({ isReady: true })
      begin()
    },
    /** Gives it the film it is shown with; without one it holds at its second. */
    attach: (to: RoundFilm | null) => {
      if (to === null) {
        hold()
        // The rings are gone with the film; the moment stays in hand.
        set({ picked: here(), heard: [], saying: null })
      }
      film = to
      if (film !== null) film.currentTime = state.at
    },
    toggle: () => {
      stepped = null
      if (state.isPlaying) hold()
      else start(state.at, { heard: state.heard, picked: null })
    },
    /** Stands at a second, and plays on from there when it plays. */
    goTo: (at: number) => {
      stepped = null
      if (state.isPlaying) {
        until = null
        start(at)
        return
      }
      set({ at, picked: null, heard: [], saying: null })
      if (film !== null) film.currentTime = at
    },
    /** How long a line is said, in seconds: a guess until it has arrived. */
    saysFor: (said: Said): number => measured(spokenIn(said)?.file ?? '')?.seconds ?? LINE_SECONDS,
    /** The words that are heard of a line on this side; null for one that is not said. */
    wordsOf: (said: Said): string | null => spokenIn(said)?.words ?? null,
    /** The song a place begins with on this side; null while it has none. */
    songIn: (lane: Lane): Pick<PlayedSong, 'title' | 'model'> | null =>
      songsOf(lane, state.isToday)[0] ?? null,
    /** How many lines of the round are said anew, or never. */
    linesAnew: (): number => round.lines.filter(isAnew).length,
    /** Plays on from a second, with the moment in hand that was pressed there. */
    from: (at: number, picked: string | null = null) => {
      until = null
      stepped = null
      start(at, { picked })
    },
    /** Plays the next place by itself, or the one before it. */
    step: (by: 1 | -1) => {
      const next = RoundPlan.beside(round, stepped ?? film?.currentTime ?? state.at, by)
      if (next === null) return
      const { at } = next.hit
      stepped = at
      until = at + STEP.after
      start(at - STEP.before, { picked: next.moment.id })
    },
    pick: (moment: string) => set({ picked: moment }),
    /** Today's sounds for the choice, or the choice for today's, at the same second. */
    changeSides: () => {
      set({ isToday: !state.isToday })
      if (film === null || !state.isPlaying || !isTakenUp) return
      const now = film.currentTime
      const changed: readonly Channel[] = [
        'sounds',
        ...(round.lines.some(isAnew) ? (['narrator'] as const) : []),
        ...(round.songs.some(({ moment }) => world.songsAt(moment.id).length > 0)
          ? (['music'] as const)
          : []),
      ]
      for (const channel of changed) {
        world.ears.hush(channel)
        takeUp(channel, now, now)
        layBetween(channel, now, laidTo, now)
      }
    },
    turn: (channel: Channel) => {
      const isOff = state.off.has(channel)
      set({
        off: new Set(
          isOff ? [...state.off].filter((one) => one !== channel) : [...state.off, channel],
        ),
      })
      world.ears.open(channel, isOff)
    },
    leave: () => hold(),
  }
}
