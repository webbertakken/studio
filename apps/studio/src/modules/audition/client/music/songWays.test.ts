// Rules: audition.md, Music: a song is heard whole, from its loudest part, all of it in thirty seconds, where its loop
// closes, and coming from the song that plays before it.
import { describe, expect, it } from 'vitest'
import { SongWays } from './songWays'

const song = { file: 'low-tide', seconds: 170, level: -18 }
const before = { file: 'first-ferry', seconds: 90, level: -20 }

const heard = (passages: ReturnType<typeof SongWays.whole>) =>
  passages.reduce((sum, { lasts, overlaps }) => sum + lasts - overlaps, 0)

describe('a song', () => {
  it('is heard whole, from any second', () => {
    expect(SongWays.whole(song)).toMatchObject([{ song, from: 0, lasts: 170, loops: false }])
    expect(SongWays.whole(song, 60)).toMatchObject([{ song, from: 60, lasts: 110 }])
  })

  it('is told in thirty seconds, from its first to its last', () => {
    const passages = SongWays.inShort(song)
    expect(passages).toHaveLength(6)
    expect(heard(passages)).toBeCloseTo(30)
    expect(passages[0]?.from).toBe(0)
    const last = passages.at(-1)
    expect((last?.from ?? 0) + (last?.lasts ?? 0)).toBeCloseTo(170)
    const froms = passages.map((one) => one.from)
    expect(froms).toEqual(froms.toSorted((a, b) => a - b))
  })

  it('is heard whole when it is no longer than that', () => {
    expect(SongWays.inShort({ ...song, seconds: 28 })).toEqual(
      SongWays.whole({ ...song, seconds: 28 }),
    )
  })

  it('runs over its end into its beginning, as the game loops it', () => {
    expect(SongWays.seam(song)).toMatchObject([{ from: 164, lasts: 12, loops: true }])
    expect(SongWays.seam({ ...song, seconds: 8 })).toMatchObject([{ from: 4, lasts: 8 }])
  })
})

describe('the loudest part', () => {
  /** A bar each two seconds, soft but for some of them. */
  const shape = (loud: Readonly<Record<number, number>>) =>
    Array.from({ length: 60 }, (_, bar) => loud[bar] ?? 20)

  it('is where ten seconds together are loudest, never one loud beat', () => {
    const long = Object.fromEntries([30, 31, 32, 33, 34].map((bar) => [bar, 70]))
    expect(SongWays.loudestOf({ seconds: 120, shape: shape({ ...long, 10: 100 }) })).toBe(60)
  })

  it('is the first of two that are as loud, and leaves ten seconds to hear', () => {
    const ends = Object.fromEntries([0, 1, 2, 3, 4, 55, 56, 57, 58, 59].map((bar) => [bar, 80]))
    expect(SongWays.loudestOf({ seconds: 120, shape: shape(ends) })).toBe(0)
    expect(SongWays.loudestOf({ seconds: 120, shape: shape({ 59: 100 }) })).toBe(110)
  })

  it('is nowhere in a song that is drawn flat, or lasts no longer', () => {
    expect(SongWays.loudestOf({ seconds: 120, shape: shape({}) })).toBeNull()
    expect(SongWays.loudestOf({ seconds: 8, shape: [10, 90, 20] })).toBeNull()
    expect(SongWays.loudestOf({ seconds: 120, shape: [] })).toBeNull()
  })
})

describe('coming from the song before it', () => {
  const coming = (change: 'cut' | 'fade' | 'crossfade') =>
    SongWays.coming(before, song, { change, seconds: 2 })

  it('begins in the midst of that song, as a player leaves it anywhere', () => {
    expect(coming('cut')[0]).toMatchObject({ song: before, from: 45 })
  })

  it('cuts from the one to the other', () => {
    expect(coming('cut')).toMatchObject([
      { lasts: 4, goesOut: 0 },
      { song, from: 0, overlaps: 0, comesIn: 0 },
    ])
  })

  it('has the one fade before the other begins', () => {
    expect(coming('fade')).toMatchObject([
      { lasts: 6, goesOut: 2 },
      { overlaps: 0, comesIn: 0 },
    ])
  })

  it('lets both sound while the one goes over into the other', () => {
    expect(coming('crossfade')).toMatchObject([
      { lasts: 6, goesOut: 2 },
      { overlaps: 2, comesIn: 2 },
    ])
  })
})
