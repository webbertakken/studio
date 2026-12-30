import type { Song } from '../../../../shared/audition/auditionApi'
import type { MomentMusic } from '../../../../shared/audition/cueSheet'

/**
 * The ways to hear a song (docs/specs/010-audition/audition.md, Music), each as the passages that are played one after
 * the other. A song of minutes is judged in seconds, from its loudest part or in short, and its two seams, its loop and
 * its beginning, by themselves.
 */

export type HeardSong = Pick<Song, 'file' | 'seconds' | 'level'>

export type Passage = {
  readonly song: HeardSong
  /** The second of the song it begins at, and how many seconds are heard. */
  readonly from: number
  readonly lasts: number
  /** Begins so many seconds before the passage ahead of it has ended. */
  readonly overlaps: number
  /** The seconds it takes to come up, and to go away at its end. */
  readonly comesIn: number
  readonly goesOut: number
  /** Whether it runs over the end of the song into its beginning. */
  readonly loops: boolean
}

export type SongWay = 'whole' | 'loudest' | 'short' | 'seam' | 'coming'

const SHORT = { places: 6, seconds: 30, over: 0.3 } as const
/** So many seconds together are the loudest part of a song: one loud beat is none. */
const LOUDEST = 10
/** Heard before a seam, and after it. */
const AROUND_LOOP = 6
const AROUND_CHANGE = { before: 4, after: 8 } as const

const PLAIN = { overlaps: 0, comesIn: 0, goesOut: 0, loops: false } as const

const whole = (song: HeardSong, from = 0): readonly Passage[] => [
  { ...PLAIN, song, from, lasts: song.seconds - from },
]

/** The second from which a song is loudest, by its shape; null when no part stands out. */
const loudestOf = ({ seconds, shape }: Pick<Song, 'seconds' | 'shape'>): number | null => {
  const many = Math.max(1, Math.round((LOUDEST / seconds) * shape.length))
  if (many >= shape.length) return null
  const sums = Array.from({ length: shape.length - many + 1 }, (_, bar) =>
    shape.slice(bar, bar + many).reduce((sum, loud) => sum + loud, 0),
  )
  const loudest = Math.max(...sums)
  return loudest === Math.min(...sums) ? null : (sums.indexOf(loudest) / shape.length) * seconds
}

/** Places spread evenly from the first second to the last, each going over into the next. */
const inShort = (song: HeardSong): readonly Passage[] => {
  const { places, seconds, over } = SHORT
  if (song.seconds <= seconds) return whole(song)
  const lasts = (seconds + (places - 1) * over) / places
  return Array.from({ length: places }, (_, place) => ({
    ...PLAIN,
    song,
    from: (place * (song.seconds - lasts)) / (places - 1),
    lasts,
    overlaps: place === 0 ? 0 : over,
    comesIn: place === 0 ? 0 : over,
    goesOut: place === places - 1 ? 0 : over,
  }))
}

const seam = (song: HeardSong): readonly Passage[] => {
  const around = Math.min(AROUND_LOOP, song.seconds / 2)
  return [{ ...PLAIN, song, from: song.seconds - around, lasts: around * 2, loops: true }]
}

type Change = Omit<MomentMusic['after'][number], 'moment'>

/** The song before is left in its midst: a player leaves it at any second. */
const coming = (
  before: HeardSong,
  song: HeardSong,
  { change, seconds }: Change,
): readonly Passage[] => {
  const going = change === 'cut' ? 0 : seconds
  const together = change === 'crossfade' ? seconds : 0
  const from = before.seconds / 2
  return [
    {
      ...PLAIN,
      song: before,
      from,
      lasts: Math.min(AROUND_CHANGE.before + going, before.seconds - from),
      goesOut: going,
    },
    {
      ...PLAIN,
      song,
      from: 0,
      lasts: Math.min(AROUND_CHANGE.after + together, song.seconds),
      overlaps: together,
      comesIn: together,
    },
  ]
}

export const SongWays = { LOUDEST, whole, loudestOf, inShort, seam, coming } as const
