import { describe, expect, it } from 'vitest'
import {
  eurOfMicroUsd,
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
