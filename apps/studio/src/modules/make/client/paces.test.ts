// Rules: playground.md (Pace).
import { describe, expect, it, vi } from 'vitest'
import type { Pace } from '../../../shared/types/pace'
import type { PlaygroundSvg } from '../../../shared/types/playground'
import { anyWaits, createPaces } from './paces'

const MINUTE = 60_000
const pace = (waiting: number): Pace => ({ waiting, secondsByModel: { flux: 20 } })

const setup = () => {
  const load = vi.fn<(models: ReadonlyArray<string>) => Promise<Pace | undefined>>()
  const clock = vi.fn(() => 0)
  return { load, clock, read: createPaces(load, clock) }
}

describe('the pace Make reads', () => {
  it('is asked once in ten minutes for the same models, in any order', async () => {
    const { load, clock, read } = setup()
    load.mockResolvedValue(pace(0))
    await read(['flux', 'svg'], false)
    clock.mockReturnValue(9 * MINUTE)
    expect(await read(['svg', 'flux'], false)).toEqual(pace(0))
    expect(load).toHaveBeenCalledTimes(1)
    await read(['songs'], false)
    clock.mockReturnValue(11 * MINUTE)
    await read(['flux', 'svg'], false)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('is asked every time while a run waits, as the queue moves', async () => {
    const { load, read } = setup()
    load.mockResolvedValueOnce(pace(3)).mockResolvedValueOnce(pace(2))
    expect((await read(['flux'], true)).waiting).toBe(3)
    expect((await read(['flux'], true)).waiting).toBe(2)
  })

  it('stays what it was when it cannot be read, and is tried again', async () => {
    const { load, read } = setup()
    load
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(pace(1))
      .mockResolvedValue(undefined)
    expect((await read(['flux'], false)).secondsByModel).toEqual({})
    expect(await read(['flux'], false)).toEqual(pace(1))
    expect(await read(['flux'], true)).toEqual(pace(1))
  })

  it('asks nothing for no model', async () => {
    const { load, read } = setup()
    await read([], false)
    expect(load).not.toHaveBeenCalled()
  })
})

describe('anyWaits', () => {
  const run = (overrides: object) =>
    ({ status: 'pending', startedAt: null, ...overrides }) as PlaygroundSvg

  it('is so for a run that no machine has, never for one a provider makes', () => {
    expect(anyWaits([run({})])).toBe(true)
    expect(anyWaits([run({ startedAt: '2026-12-12T11:57:00Z' })])).toBe(false)
    expect(anyWaits([run({ status: 'done' })])).toBe(false)
    expect(anyWaits([run({ route: 'hosted' })])).toBe(false)
  })
})
