import { Heard } from '../../../../shared/audition/ear/heard'
import type { Passage, SongWay } from './songWays'

/**
 * Plays a song by its passages (docs/specs/010-audition/audition.md, Music), one voice taking over from the other, so
 * that no passage waits for the next to load. A song is streamed as the game streams it, as three minutes are too much to
 * hold decoded.
 */

export type SongVoice = {
  /** Stands a song at a second; answers whether it can be heard there. */
  readonly cue: (song: {
    readonly url: string
    readonly at: number
    readonly loops: boolean
  }) => Promise<boolean>
  /** Answers whether the browser lets it be heard. */
  readonly play: () => Promise<boolean>
  readonly hold: () => void
  /** The second of the song it stands at. */
  readonly second: () => number
  readonly hasEnded: () => boolean
  /** Goes to a loudness, as an amplitude, in so many seconds. */
  readonly fade: (to: number, seconds: number) => void
}

export type SongVoices = {
  readonly pair: readonly [SongVoice, SongVoice]
  /** Called within the press that asks for a song, as a browser lets nothing be heard before one. */
  readonly wake: () => void
  /** Lower while the narrator speaks, as the game does it. */
  readonly duck: (isDucked: boolean) => void
}

export type DeckWorld = {
  readonly voices: SongVoices
  readonly urlOf: (file: string) => string
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

export type DeckState = {
  /** The song that was asked for, and how; null in silence. */
  readonly playing: { readonly file: string; readonly way: SongWay } | null
  /** The song that is heard right now: another one while the song before still sounds. */
  readonly heard: string | null
}

const TICK_MS = 40
/** Every beginning takes this long, so that it is no click. */
const EDGE = 0.03

/** How long a passage has been heard, over the end of its song too. */
const heardFor = ({ song, from, loops }: Passage, second: number): number =>
  loops && second < from - 1 ? second + song.seconds - from : second - from

type Asked = {
  readonly file: string
  readonly way: SongWay
  readonly passages: readonly Passage[]
  /** Called once it was heard to its end. */
  readonly onEnd?: () => void
  /** Called when a song of it cannot be heard. */
  readonly onLost: () => void
}

export type SongDeck = ReturnType<typeof createSongDeck>

export const createSongDeck = ({ voices, urlOf, after }: DeckWorld) => {
  let state: DeckState = { playing: null, heard: null }
  /** Counts what was asked for, so that an older one knows it was called off. */
  let turn = 0
  let voice: SongVoice | null = null
  const listeners = new Set<() => void>()

  const set = (change: Partial<DeckState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const stop = () => {
    turn += 1
    for (const one of voices.pair) one.hold()
    voice = null
  }
  const hold = () => {
    stop()
    if (state.playing !== null) set({ playing: null, heard: null })
  }

  const voiceAt = (index: number): SongVoice => voices.pair[index % 2 === 0 ? 0 : 1]
  const pause = () => new Promise<void>((done) => void after(TICK_MS, done))

  const perform = async ({ passages, onEnd, onLost }: Asked): Promise<void> => {
    const own = turn
    const isOff = () => turn !== own
    const cue = (index: number): Promise<boolean> => {
      const passage = passages[index]
      return passage === undefined
        ? Promise.resolve(true)
        : voiceAt(index).cue({
            url: urlOf(passage.song.file),
            at: passage.from,
            loops: passage.loops,
          })
    }
    let isThere = cue(0)
    for (const [index, passage] of passages.entries()) {
      const now = voiceAt(index)
      const next = passages[index + 1]
      const loud = Heard.songGainOf(passage.song)
      /** Waits until so much of the passage was heard; answers whether it still matters. */
      const until = async (seconds: number): Promise<boolean> => {
        while (!isOff() && !now.hasEnded() && heardFor(passage, now.second()) < seconds)
          await pause()
        return !isOff()
      }

      now.fade(0, 0)
      const canBeHeard = (await isThere) && !isOff() && (await now.play())
      if (isOff()) return
      if (!canBeHeard) {
        hold()
        onLost()
        return
      }
      now.fade(loud, Math.max(EDGE, passage.comesIn))
      voice = now
      set({ heard: passage.song.file })

      if (!(await until(passage.overlaps))) return
      if (index > 0) voiceAt(index - 1).hold()
      isThere = cue(index + 1)
      if (passage.goesOut > 0) {
        if (!(await until(passage.lasts - passage.goesOut))) return
        now.fade(0, passage.goesOut)
      }
      if (!(await until(passage.lasts - (next?.overlaps ?? 0)))) return
    }
    stop()
    const ended = turn
    onEnd?.()
    // Nothing else was asked for at its end.
    if (turn === ended) hold()
  }

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => listeners.delete(told)
    },
    get: () => state,
    /** The second the song that is heard stands at. */
    second: (): number => voice?.second() ?? 0,
    play: (asked: Asked) => {
      stop()
      voices.wake()
      set({ playing: { file: asked.file, way: asked.way }, heard: null })
      void perform(asked)
    },
    hold,
    duck: voices.duck,
  } as const
}
