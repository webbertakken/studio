// Rules: information-architecture.md (Explore): works keep their own proportions, every tile's place is known before
// its picture loads, and works that join at the end move nothing already shown.
import { describe, expect, it } from 'vitest'
import { ratioOf, STACK_RISE, wallOf } from './wallLayout'

const tile = (ratio: number, stacked = false) => ({ ratio, stacked })

describe('wallOf', () => {
  it('fits as many columns as hold a tile of 220 px, and two on a phone', () => {
    const lefts = (width: number) =>
      new Set(
        wallOf(
          Array.from({ length: 12 }, () => tile(1)),
          { width, caption: 0 },
        ).places.map((place) => place.left),
      ).size
    expect(lefts(1124)).toBe(4)
    expect(lefts(358)).toBe(2)
    expect(lefts(288)).toBe(2)
  })

  it('gives each tile its own proportions in the column that is shortest', () => {
    const { places, height } = wallOf([tile(2), tile(1), tile(1), tile(1)], {
      width: 692,
      caption: 0,
    })
    expect(places).toEqual([
      { left: 0, top: 0, width: 220, art: 110 },
      { left: 236, top: 0, width: 220, art: 220 },
      { left: 472, top: 0, width: 220, art: 220 },
      { left: 0, top: 126, width: 220, art: 220 },
    ])
    expect(height).toBe(346)
  })

  it('makes room for a stack’s rise and for the words under a tile', () => {
    const { places, height } = wallOf([tile(1, true), tile(1), tile(1), tile(1)], {
      width: 692,
      caption: 40,
    })
    // The stack is taller than its neighbours, so the fourth stands under the second.
    expect(places[3]).toEqual({ left: 236, top: 276, width: 220, art: 220 })
    expect(height).toBe(Math.max(STACK_RISE + 260, 276 + 260))
  })

  it('moves nothing already shown when more works join', () => {
    const some = [tile(1.3), tile(1, true), tile(0.7), tile(1), tile(1.5)]
    const room = { width: 900, caption: 0 }
    expect(wallOf([...some, tile(1), tile(2)], room).places.slice(0, 5)).toEqual(
      wallOf(some, room).places,
    )
  })
})

describe('ratioOf', () => {
  it('is the picture’s own, kept from a sliver or a banner, and square when unknown', () => {
    expect(ratioOf({ width: 1360, height: 1024 })).toBeCloseTo(1.328)
    expect(ratioOf({ width: 4000, height: 400 })).toBe(1.8)
    expect(ratioOf({ width: 400, height: 4000 })).toBe(0.6)
    expect(ratioOf({ width: null, height: null })).toBe(1)
  })
})
