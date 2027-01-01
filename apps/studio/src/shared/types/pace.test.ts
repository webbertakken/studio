import { describe, expect, it } from 'vitest'
import { Pace } from './pace'

describe('Pace', () => {
  it("takes each model's median, so a cold start does not stand for the rest", () => {
    const pace = Pace.of(3, [
      { model: 'flux', seconds: 18 },
      { model: 'flux', seconds: 240 },
      { model: 'flux', seconds: 22 },
      { model: 'svg', seconds: 130 },
      { model: 'svg', seconds: Number.NaN },
    ])
    expect(pace).toEqual({ waiting: 3, secondsByModel: { flux: 22, svg: 130 } })
  })

  it.each([
    [3, 'about 5 s'],
    [22, 'about 20 s'],
    [91, 'about 90 s'],
    [119, 'about 2 min'],
    [130, 'about 2 min'],
    [460, 'about 8 min'],
  ])('says %d seconds as %s', (seconds, words) => {
    expect(Pace.words({ waiting: 0, secondsByModel: { flux: seconds } }, 'flux')).toBe(words)
  })

  it('says nothing of a model it has not seen, or of none', () => {
    expect(Pace.words(Pace.unknown, 'flux')).toBeNull()
    expect(Pace.words(Pace.unknown, null)).toBeNull()
  })

  it('says how many runs wait, and nothing while yours is the only one', () => {
    expect(Pace.waitingWords({ ...Pace.unknown, waiting: 7 })).toBe('7 runs wait')
    expect(Pace.waitingWords({ ...Pace.unknown, waiting: 1 })).toBeNull()
    expect(Pace.waitingWords({ ...Pace.unknown, waiting: 100 })).toBe('100 or more runs wait')
  })
})
