// What the player at the bottom plays (information-architecture.md, Audio player): a list of songs, the one playing,
// and whether the next one follows when it ends (Autoplay, kept for the next visit). Pure, so the order is tested
// without audio; the bar plays what it says.
import type { VolumeStorage } from './volume'

/** One song the bar can play. */
export type Track = {
  readonly id: string
  readonly src: string
  readonly title: string
  /** Short facts said under the title: tempo, key, length. */
  readonly detail?: string
  /** Its cover picture, where it has one. */
  readonly cover?: string | null
}

export type NowPlaying = {
  readonly current: Track | null
  /** Whether it is meant to sound now. */
  readonly playing: boolean
  readonly autoplay: boolean
  readonly hasPrevious: boolean
  readonly hasNext: boolean
}

const AUTOPLAY_KEY = 'studio.autoplay'

export const createNowPlaying = (storage: VolumeStorage | null) => {
  let queue: ReadonlyArray<Track> = []
  let index: number | null = null
  let playing = false
  let autoplay = (() => {
    try {
      return storage?.getItem(AUTOPLAY_KEY) !== 'false'
    } catch {
      return true
    }
  })()
  const snapshot = (): NowPlaying => ({
    current: index === null ? null : (queue[index] ?? null),
    playing,
    autoplay,
    hasPrevious: index !== null && index > 0,
    hasNext: index !== null && index < queue.length - 1,
  })
  let current = snapshot()
  const listeners = new Set<() => void>()
  const changed = () => {
    current = snapshot()
    for (const listener of listeners) listener()
  }
  const step = (by: number) => {
    if (index === null) return
    const next = index + by
    if (next < 0 || next >= queue.length) return
    index = next
    playing = true
    changed()
  }
  return {
    read: (): NowPlaying => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Play `list[at]`, the rest of `list` following it in order. */
    play: (list: ReadonlyArray<Track>, at: number) => {
      if (at < 0 || at >= list.length) return
      queue = list
      index = at
      playing = true
      changed()
    },
    toggle: () => {
      if (index === null) return
      playing = !playing
      changed()
    },
    next: () => step(1),
    previous: () => step(-1),
    /** The song played to its end: the next follows with Autoplay on, else it stops. */
    ended: () => {
      if (index === null) return
      if (autoplay && index < queue.length - 1) {
        step(1)
        return
      }
      playing = false
      changed()
    },
    /** What the audio did by itself: paused by another player or a media key, or resumed. */
    heard: (sounding: boolean) => {
      if (sounding === playing) return
      playing = sounding
      changed()
    },
    setAutoplay: (on: boolean) => {
      autoplay = on
      try {
        storage?.setItem(AUTOPLAY_KEY, String(on))
      } catch {
        // Storage refused (a private window): Autoplay holds for this visit.
      }
      changed()
    },
    close: () => {
      queue = []
      index = null
      playing = false
      changed()
    },
  }
}

export type NowPlayingStore = ReturnType<typeof createNowPlaying>

/** The page's player at the bottom. */
export const nowPlaying: NowPlayingStore = createNowPlaying(
  typeof localStorage === 'undefined' ? null : localStorage,
)
