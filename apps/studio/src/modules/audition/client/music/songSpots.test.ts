// Rules: audition.md, Music: each song keeps its place until it was heard to its end.
import { describe, expect, it, vi } from 'vitest'
import { createSongSpots, type Spot } from './songSpots'

const tide = { file: 'low-tide.mp3', seconds: 120 }
const ferry = { file: 'last-ferry.mp3', seconds: 90 }

const spotsWith = (kept: readonly Spot[] = []) => {
  const write = vi.fn()
  return { spots: createSongSpots({ read: () => kept, write }), write }
}

describe('the place of a song', () => {
  it('is where it was left, and is remembered at once', () => {
    const { spots, write } = spotsWith()
    spots.leave(tide, 40)
    spots.leave(tide, 44)
    expect(spots.of(tide.file)).toBe(44)
    expect(spots.of(ferry.file)).toBe(0)
    expect(write).toHaveBeenLastCalledWith([{ file: tide.file, second: 44 }])
  })

  it('is gone once the song was heard, or all but heard', () => {
    const { spots } = spotsWith([{ file: tide.file, second: 40 }])
    spots.leave(tide, 118)
    expect(spots.of(tide.file)).toBe(0)
    spots.leave(ferry, 12)
    spots.forget(ferry.file)
    expect(spots.of(ferry.file)).toBe(0)
  })

  it('tells which song of a place was left last', () => {
    const { spots } = spotsWith([{ file: ferry.file, second: 3 }])
    spots.leave(tide, 9)
    expect(spots.lastOf([ferry.file, tide.file])).toBe(tide.file)
    expect(spots.lastOf([ferry.file])).toBe(ferry.file)
    expect(spots.lastOf(['squall.mp3'])).toBeNull()
  })

  it('is remembered of the sixty songs that were left last', () => {
    const { spots } = spotsWith()
    for (let nth = 0; nth < 61; nth += 1) spots.leave({ file: `${nth}.mp3`, seconds: 99 }, 9)
    expect([spots.of('0.mp3'), spots.of('1.mp3')]).toEqual([0, 9])
  })
})
