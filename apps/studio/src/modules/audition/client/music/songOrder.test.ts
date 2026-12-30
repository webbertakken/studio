// Rules: audition.md, Music: no casting moves a row while a song is in hand; what is new waits for a press.
import { describe, expect, it, vi } from 'vitest'
import { castingLineOf, fileOf, listedOf } from '../casting/castingLine.fixture'
import { createSongOrder } from './songOrder'

const found = (...ranks: number[]) =>
  castingLineOf({ moment: 'harbour', shortlist: ranks.map((rank) => listedOf(rank)) })
const files = (...ranks: number[]) => ranks.map(fileOf)

describe('the songs of a casting', () => {
  it('stand as the judge has them, and anew after each hearing', () => {
    const order = createSongOrder()
    order.learn(found(1, 2), false)
    order.learn(found(3, 1, 2), false)
    expect(order.filesAt('harbour')).toEqual(files(3, 1, 2))
    expect(order.get().waiting).toEqual({})
  })

  it('stay where they are while a song is in hand, until a press', () => {
    const order = createSongOrder()
    order.learn(found(1, 2), false)
    order.learn(found(3, 2, 4), true)
    expect(order.filesAt('harbour')).toEqual(files(1, 2))
    expect(order.get().waiting).toEqual({ harbour: 2 })
    order.show(found(3, 2, 4))
    expect(order.filesAt('harbour')).toEqual(files(3, 2, 4))
    expect(order.get().waiting).toEqual({})
  })

  it('wait as an order alone when no song is new, and for nothing once it is as it was', () => {
    const order = createSongOrder()
    order.learn(found(1, 2), false)
    order.learn(found(2, 1), true)
    expect(order.get().waiting).toEqual({ harbour: 0 })
    order.learn(found(1, 2), true)
    expect(order.get().waiting).toEqual({})
  })

  it('make way at once for a casting that somebody began', () => {
    const order = createSongOrder()
    order.learn(found(1, 2), false)
    order.learn({ ...found(), id: 'next' }, true)
    expect(order.filesAt('harbour')).toEqual([])
  })

  it('tell the page once for what changed, and not for what did not', () => {
    const order = createSongOrder()
    order.learn(found(1), false)
    const told = vi.fn()
    order.listen(told)
    order.learn(found(1), false)
    order.learn(found(1), true)
    expect(told).not.toHaveBeenCalled()
  })
})
