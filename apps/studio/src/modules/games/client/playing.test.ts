// Rules: docs/specs/011-games/games.md, What a person can play.
import { describe, expect, it } from 'vitest'
import type { Play } from '../../../shared/games/gamesApi'
import { isOfNow, Playing } from './playing'

const PLAY: Play = {
  files: ['a.webp', 'b.webp'],
  ratio: 2,
  rings: [
    [20, 50, 5],
    [28, 50, 5],
    [80, 50, 5],
  ],
  at: '2030-01-02T10:00:00.000Z',
}
const begun = Playing.begin(PLAY)
const press = (x: number, y: number, playing = begun) => Playing.press(playing, PLAY, { x, y }, 7.4)

describe('looking for the places', () => {
  it('finds a place within its ring and a fifth past it, as wide as it is high', () => {
    expect(press(85.9, 50)).toMatchObject({ became: 'found', playing: { found: [null, null, 7] } })
    expect(press(86.1, 50)).toMatchObject({ became: 'missed', playing: { missed: 1 } })
    expect(press(80, 61.9).became).toBe('found')
    expect(press(80, 62.1).became).toBe('missed')
  })

  it('finds the one that is left where two reach the press, and says so when both are found', () => {
    const one = press(23, 50)
    expect(one.playing.found).toEqual([7, null, null])
    const both = press(23, 50, one.playing)
    expect(both.playing.found).toEqual([7, 7, null])
    expect(press(23, 50, both.playing)).toEqual({ playing: both.playing, became: 'again' })
  })

  it('is over once all are found, or shown', () => {
    expect(Playing.isOver(begun)).toBe(false)
    expect(Playing.isOver(Playing.show(begun))).toBe(true)
    expect(Playing.isOver({ ...begun, found: [1, 2, 3] })).toBe(true)
  })

  it('hints at one that is left, another each time', () => {
    const first = Playing.hint({ ...begun, found: [3, null, null] })
    expect(first.place).toBe(1)
    expect(Playing.hint(first.playing).place).toBe(2)
  })

  it('marks what looked wrong on the picture where it was seen, and unmarks it there', () => {
    const marked = Playing.mark(begun, PLAY, 1, { x: 40, y: 40 })
    expect(marked.wrong).toEqual([[1, 40, 40]])
    expect(Playing.mark(marked, PLAY, 0, { x: 40, y: 40 }).wrong).toHaveLength(2)
    expect(Playing.mark(marked, PLAY, 1, { x: 42, y: 41 }).wrong).toEqual([])
  })
})

describe('a verdict', () => {
  it('is of what stood when it was said', () => {
    const at = (hour: string) => ({ kind: 'verdict' as const, at: `2030-01-02T${hour}:00:00.000Z` })
    expect(isOfNow(at('11'), PLAY)).toBe(true)
    expect(isOfNow(at('09'), PLAY)).toBe(false)
    expect(isOfNow({ ...at('09'), kind: 'wish' }, PLAY)).toBe(true)
  })
})
