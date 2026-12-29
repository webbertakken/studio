import { describe, expect, it } from 'vitest'
import { MemoryShortages, MOST_WAIT_MS } from './memoryShortages'

const SONG = 'ace-music-v1-flash'
const HEARTBEAT_MS = 5_000
const MINUTE_MS = 60_000

/** A machine that stays short of memory for `lastingMs`, asked on every idle heartbeat it may be asked. */
const askedDuring = (lastingMs: number): number[] => {
  const asked: number[] = []
  let shortages: MemoryShortages = {}
  for (let now = 0; now <= lastingMs; now += HEARTBEAT_MS) {
    if (MemoryShortages.waiting(shortages, now).includes(SONG)) continue
    asked.push(now)
    shortages = MemoryShortages.refuse(shortages, SONG, now)
  }
  return asked
}

describe('MemoryShortages (worker-pool.md, insufficient_memory)', () => {
  it('asks again on the next heartbeat after a first refusal', () => {
    const shortages = MemoryShortages.refuse(undefined, SONG, 1000)

    expect(MemoryShortages.waiting(shortages, 1000)).toEqual([])
  })

  it('waits a tenth of the time the machine has been short', () => {
    const first = MemoryShortages.refuse(undefined, SONG, 0)
    const later = MemoryShortages.refuse(first, SONG, 100_000)

    expect(MemoryShortages.waiting(later, 109_999)).toEqual([SONG])
    expect(MemoryShortages.waiting(later, 110_000)).toEqual([])
  })

  it('never waits longer than MOST_WAIT_MS', () => {
    const asked = askedDuring(6 * 60 * MINUTE_MS)
    const waits = asked.slice(1).map((at, index) => at - (asked[index] ?? 0))

    expect(Math.max(...waits)).toBe(MOST_WAIT_MS)
  })

  it('asks a machine that is short all day a tenth as often as every heartbeat', () => {
    const day = 24 * 60 * MINUTE_MS

    expect(askedDuring(day).length).toBeLessThan(day / HEARTBEAT_MS / 10)
  })

  it('starts anew once no refusal came for twice the longest wait', () => {
    const first = MemoryShortages.refuse(undefined, SONG, 0)
    const again = MemoryShortages.refuse(first, SONG, 2 * MOST_WAIT_MS + 1)

    expect(MemoryShortages.waiting(again, 2 * MOST_WAIT_MS + 1)).toEqual([])
  })

  it('ends for a model the machine took, and for no other', () => {
    const song = MemoryShortages.refuse(undefined, SONG, 0)
    const both = MemoryShortages.refuse(song, 'unlimited-svg', 0)

    expect(Object.keys(MemoryShortages.end(both, SONG))).toEqual(['unlimited-svg'])
  })

  it('drops a shortage that is over when it records another', () => {
    const song = MemoryShortages.refuse(undefined, SONG, 0)
    const later = MemoryShortages.refuse(song, 'unlimited-svg', 2 * MOST_WAIT_MS + 1)

    expect(Object.keys(later)).toEqual(['unlimited-svg'])
  })

  it('reads no shortages as none', () => {
    expect(MemoryShortages.waiting(undefined, 0)).toEqual([])
    expect(MemoryShortages.askedLast(undefined, 0)).toEqual([])
  })

  it('asks last for the models refused lately, the one refused longest ago first', () => {
    const svg = MemoryShortages.refuse(undefined, 'unlimited-svg', 0)
    const both = MemoryShortages.refuse(svg, SONG, HEARTBEAT_MS)
    const svgAgain = MemoryShortages.refuse(both, 'unlimited-svg', 2 * HEARTBEAT_MS)

    expect(MemoryShortages.askedLast(both, HEARTBEAT_MS)).toEqual(['unlimited-svg', SONG])
    expect(MemoryShortages.askedLast(svgAgain, 3 * HEARTBEAT_MS)).toEqual([SONG, 'unlimited-svg'])
  })

  it('asks last for no model that is not asked for at all, nor for one whose shortage is over', () => {
    const first = MemoryShortages.refuse(undefined, SONG, 0)
    const later = MemoryShortages.refuse(first, SONG, 100_000)

    expect(MemoryShortages.askedLast(later, 109_999)).toEqual([])
    expect(MemoryShortages.askedLast(later, 100_000 + 2 * MOST_WAIT_MS + 1)).toEqual([])
  })

  it.each([
    [{ [SONG]: { since: 0, refusedAt: 1 } }, true],
    [{}, true],
    [{ [SONG]: { since: 0 } }, false],
    [{ [SONG]: 1000 }, false],
    [[SONG], false],
    [null, false],
  ])('reads %o from an attachment as well formed: %s', (value, wellFormed) => {
    expect(MemoryShortages.isWellFormed(value)).toBe(wellFormed)
  })
})
