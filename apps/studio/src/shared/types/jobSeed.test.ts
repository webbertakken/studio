import { describe, expect, it } from 'vitest'
import { JobSeed } from './jobSeed'

describe('JobSeed', () => {
  it('draws a fresh whole seed below 2^31 per job, so a re-run is a new attempt', () => {
    const seeds = new Set(Array.from({ length: 50 }, () => JobSeed.fresh()))
    expect(seeds.size).toBeGreaterThan(45)
    for (const seed of seeds) expect(JobSeed.is(seed)).toBe(true)
  })

  it('takes a whole number from 0 to 2^31 - 1 as a seed, and nothing else', () => {
    for (const seed of [0, 7, JobSeed.RANGE - 1]) expect(JobSeed.is(seed)).toBe(true)
    for (const bad of [-1, 1.5, JobSeed.RANGE, '7', null, undefined, Number.NaN]) {
      expect(JobSeed.is(bad)).toBe(false)
    }
  })
})
