// Rules: audition.md, A casting on the page: how long in plain words, and an honest word for every way it can end.
import { describe, expect, it } from 'vitest'
import { castingLineOf, listedOf } from './castingLine.fixture'
import { CastingWords } from './castingWords'

describe('how long a casting takes', () => {
  it.each([
    [20, 'less than a minute'],
    [70, 'about a minute'],
    [540, 'about 9 minutes'],
    [5_400, 'about 1½ hours'],
    [20_500, 'about 5½ hours'],
    [21_600, 'about 6 hours'],
  ])('says %i seconds as "%s"', (seconds, words) => {
    expect(CastingWords.about(seconds)).toBe(words)
  })

  it('counts the sounds and the hours of many moments', () => {
    expect(CastingWords.costOf(1).sounds).toBe(72)
    expect(CastingWords.costOf(1).takes).toMatch(/^about \d+ minutes$/)
    expect(CastingWords.costOf(38).takes).toMatch(/hours$/)
  })
})

describe('what came of a casting', () => {
  const outcome = (change: Parameters<typeof castingLineOf>[0]) =>
    CastingWords.outcomeOf(castingLineOf(change))

  it('says nothing while it runs, and nothing of ten good ones', () => {
    expect(outcome({ state: 'making' })).toBeNull()
    expect(outcome({ state: 'done' })).toBeNull()
  })

  it('names fewer than ten, and none', () => {
    const six = outcome({ shortlist: [1, 2, 3, 4, 5, 6].map((one) => listedOf(one)), good: 6 })
    expect(six).toMatchObject({ kind: 'fewer', title: '6 sounds fitted, not ten' })
    expect(outcome({ shortlist: [], good: 0 })).toMatchObject({ kind: 'none' })
  })

  it('says that nobody judged them, and why', () => {
    const unjudged = outcome({ good: null, why: 'The studio has no judge for sounds yet.' })
    expect(unjudged?.kind).toBe('unjudged')
    expect(unjudged?.says).toContain('The studio has no judge for sounds yet.')
  })

  it('tells a casting that was stopped from one that failed', () => {
    expect(outcome({ state: 'stopped' })?.says).toBe('It had found 10 by then.')
    expect(outcome({ state: 'failed', why: 'No sound came.' })?.says).toBe('No sound came.')
  })
})
