import { describe, expect, it } from 'vitest'
import {
  eurOfMicroUsd,
  fitsCap,
  HOSTED_DEFAULT_CAP_CENTS,
  isHostedProvider,
  microUsdOf,
  monthOf,
  parseCapEur,
  usdOfMicro,
} from './providers'

describe('hosted providers', () => {
  it('knows exactly BFL and Replicate', () => {
    expect(isHostedProvider('bfl')).toBe(true)
    expect(isHostedProvider('replicate')).toBe(true)
    expect(isHostedProvider('fal')).toBe(false)
    expect(isHostedProvider(undefined)).toBe(false)
  })

  it('starts BFL at €10 and Replicate at €5 a month', () => {
    expect(HOSTED_DEFAULT_CAP_CENTS).toEqual({ bfl: 1000, replicate: 500 })
  })
})

describe('call money', () => {
  it('keeps dollars as whole micro-dollars', () => {
    expect(microUsdOf(0.024)).toBe(24_000)
    expect(microUsdOf(0.0336)).toBe(33_600)
    expect(usdOfMicro(48_000)).toBe(0.048)
  })

  it('converts to euros at 0.92', () => {
    expect(eurOfMicroUsd(1_000_000)).toBeCloseTo(0.92, 10)
  })

  it('admits a call that lands exactly on the cap and refuses one cent over', () => {
    // €5 = 5 / 0.92 dollars.
    const capMicroUsd = Math.floor((5 / 0.92) * 1_000_000)
    expect(fitsCap(capMicroUsd - 24_000, 24_000, 500)).toBe(true)
    expect(fitsCap(capMicroUsd, 24_000, 500)).toBe(false)
  })

  it('refuses everything under a zero cap', () => {
    expect(fitsCap(0, 1, 0)).toBe(false)
    expect(fitsCap(0, 0, 0)).toBe(true)
  })
})

describe('parseCapEur', () => {
  it('reads euros as cents', () => {
    expect(parseCapEur(12.5)).toEqual({ ok: true, capCents: 1250 })
    expect(parseCapEur(0)).toEqual({ ok: true, capCents: 0 })
    expect(parseCapEur(1000)).toEqual({ ok: true, capCents: 100_000 })
  })

  it('names what is wrong with a cap', () => {
    expect(parseCapEur('10')).toEqual({ ok: false, error: 'capEur must be a number of euros' })
    expect(parseCapEur(Number.NaN)).toEqual({
      ok: false,
      error: 'capEur must be a number of euros',
    })
    expect(parseCapEur(1.234)).toEqual({ ok: false, error: 'capEur takes at most two decimals' })
    expect(parseCapEur(-1)).toEqual({ ok: false, error: 'capEur must be from 0 to 1000' })
    expect(parseCapEur(1000.01)).toEqual({ ok: false, error: 'capEur must be from 0 to 1000' })
  })
})

describe('monthOf', () => {
  it('buckets by the UTC calendar month', () => {
    expect(monthOf('2026-10-31T23:59:59.999Z')).toBe('2026-10')
    expect(monthOf('2026-11-01T00:00:00.000Z')).toBe('2026-11')
    expect(monthOf('2026-11-01T00:30:00.000+01:00')).toBe('2026-10')
  })
})
