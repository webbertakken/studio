// Rules: audio-judges.md, "From answers to an order". Where a rule holds for every hearing, it is tried on many drawn
// from a fixed seed.
import { describe, expect, it } from 'vitest'
import type { HeardTake, JudgeQuestion } from '../types/audioJudge'
import { heardTake, printOf } from '../types/hearing.fixture'
import { drawn } from './drawn.fixture'
import { JudgeWeights } from './judgeWeights'
import { Prints } from './prints'
import { Taste } from './taste'
import { Weighing } from './weighing'

const QUESTIONS: readonly JudgeQuestion[] = [
  { id: 'knock', ask: 'Is it a dry knock on wood?', wants: 'yes' },
  { id: 'short', ask: 'Is it over at once?', wants: 'yes' },
  { id: 'near', ask: 'Is it close by?', wants: 'yes' },
  { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
]
const weights = JudgeWeights.even
const FINE = { knock: 0.9, short: 0.9, near: 0.9, voice: 0.1 }

const weigh = (
  takes: readonly HeardTake[],
  silence: Readonly<Record<string, number>> = {},
  taste?: Taste,
) =>
  Weighing.weigh(
    { silence, takes },
    { questions: QUESTIONS, weights, ...(taste === undefined ? {} : { taste }) },
  )

/** Hearings of 1 to 40 takes with answers of every kind. */
const HEARINGS = Array.from({ length: 60 }, (_, seed) => {
  const draw = drawn(seed)
  const answers = () => Object.fromEntries(QUESTIONS.map(({ id }) => [id, draw()]))
  return {
    silence: Object.fromEntries(QUESTIONS.map(({ id }) => [id, draw() * 0.45])),
    takes: Array.from({ length: 1 + Math.floor(draw() * 40) }, (_unused, index) => ({
      ...heardTake(`t${index}`, answers()),
      production: 1 + Math.round(draw() * 9),
      enjoyment: 1 + Math.round(draw() * 9),
      likeness: seed % 2 === 0 ? draw() : null,
    })),
  }
})

describe('the fit of a take', () => {
  it('is how well it meets what was wanted, and what must not be heard counts turned round', () => {
    const [take] = weigh([heardTake('a', { knock: 1, short: 0.5, near: 1, voice: 0 })]).takes

    expect(take).toMatchObject({ met: { knock: 1, short: 0.5, near: 1, voice: 1 }, fit: 0.875 })
    expect(take?.weakest).toBe(0.5)
  })

  it('takes off what silence gave, for a yes that was wanted and for one that was not', () => {
    const silence = { knock: 0.4, voice: 0.4 }
    const [take] = weigh([heardTake('a', { ...FINE, knock: 0.4, voice: 0.4 })], silence).takes

    expect(take?.met).toMatchObject({ knock: 0, voice: 1 })
  })

  it('leaves out a question the judge answers yes of silence', () => {
    const heard = weigh([heardTake('a', { ...FINE, knock: 0 })], { knock: 0.8, voice: 0.9 })

    expect(heard.counted).toEqual(['short', 'near'])
    expect(heard.takes[0]?.fit).toBeCloseTo(0.9)
  })

  it('is nothing when the judge says yes to silence whatever it is asked', () => {
    const deaf = { knock: 0.9, short: 0.9, near: 0.9, voice: 0.9 }

    expect(weigh([heardTake('a', FINE)], deaf)).toEqual({ takes: [], counted: [] })
  })

  it('says why: what a take meets best, and what it meets worst', () => {
    const met = { knock: 0.9, short: 0.2, near: 0.7, voice: 0.8 }

    expect(Weighing.reasonsOf({ met })).toEqual({ best: ['knock', 'voice'], worst: 'short' })
  })
})

describe('the order of a hearing', () => {
  it('stands every take that was heard once, the best first, with numbers from 0 to 1', () => {
    for (const { takes, silence } of HEARINGS) {
      const weighed = weigh(takes, silence).takes
      const scores = weighed.map((one) => one.score)

      expect(weighed.map((one) => one.id).toSorted()).toEqual(takes.map((one) => one.id).toSorted())
      expect(scores).toEqual(scores.toSorted((one, other) => other - one))
      for (const { score, fit, weakest } of weighed) {
        for (const number of [score, fit, weakest]) expect(number).toBeGreaterThanOrEqual(0)
        for (const number of [score, fit]) expect(number).toBeLessThanOrEqual(1)
        expect(weakest).toBeLessThanOrEqual(fit + 1e-9)
      }
    }
  })

  it('does not hang on the order the takes came in', () => {
    for (const { takes, silence } of HEARINGS) {
      const byId = (weighed: ReturnType<typeof weigh>) =>
        Object.fromEntries(weighed.takes.map((one) => [one.id, one.score]))

      expect(byId(weigh(takes.toReversed(), silence))).toEqual(byId(weigh(takes, silence)))
    }
  })

  it('never puts a take lower for meeting a question better', () => {
    for (const { takes, silence } of HEARINGS) {
      const [first, ...others] = takes
      if (first === undefined) continue
      const scoreOf = (weighed: ReturnType<typeof weigh>) =>
        weighed.takes.find((one) => one.id === first.id)?.score ?? 0
      const better = { ...first, answers: { ...first.answers, knock: 1, voice: 0 } }

      expect(scoreOf(weigh([better, ...others], silence))).toBeGreaterThanOrEqual(
        scoreOf(weigh(takes, silence)) - 1e-9,
      )
    }
  })

  it('holds close scores for a tie, and never one of takes farther apart than the wobble', () => {
    for (const { takes, silence } of HEARINGS) {
      const byRank = Map.groupBy(weigh(takes, silence).takes, (one) => one.rank)
      for (const [rank, tie] of byRank) {
        const scores = tie.map((one) => one.score)
        expect(Math.max(...scores) - Math.min(...scores)).toBeLessThan(weights.wobble)
        expect(rank).toBeGreaterThan(0)
      }
    }
  })

  it('goes by fit first: the prettiest take that misses the brief stands last', () => {
    const pretty = { ...heardTake('pretty', { ...FINE, knock: 0.1, short: 0.2 }), enjoyment: 10 }

    const { takes } = weigh([pretty, heardTake('plain', FINE)])

    expect(takes.map(({ id }) => id)).toEqual(['plain', 'pretty'])
    expect(takes.map(({ isGoodEnough }) => isGoodEnough)).toEqual([true, false])
  })
})

describe('the floor of production', () => {
  const made = (productions: readonly number[]) =>
    weigh(productions.map((production, index) => ({ ...heardTake(`t${index}`, FINE), production })))
      .takes.filter((one) => one.isPoor)
      .map((one) => one.id)
      .toSorted()

  it('takes the worst fifth away and says nothing above it', () => {
    expect(made([1, 2, 9, 9, 9, 9, 9, 9, 9, 9])).toEqual(['t0', 't1'])
  })

  it('takes nobody away where all are alike, or where there are few', () => {
    expect(made([5, 5, 5, 5, 5, 5, 5, 5, 5, 5])).toEqual([])
    expect(made([1, 9, 9])).toEqual([])
  })
})

describe('the taste of a person in the order', () => {
  it('turns two takes that fit alike, and never lifts what misses the brief', () => {
    const [bright, dull] = [printOf((at) => at % 90), printOf((at) => 90 - (at % 90))]
    const screens = Array.from({ length: 6 }, (_, index) => ({
      moment: `m${index % 3}`,
      kept: [Prints.read(bright)],
      passed: Array.from({ length: 9 }, () => Prints.read(dull)),
    }))
    const taste = Taste.learn(screens)
    const [liked, other] = [
      { ...heardTake('liked', FINE), print: bright },
      { ...heardTake('other', { ...FINE, near: 0.92 }), print: dull },
    ]
    const missing = { ...liked, id: 'missing', answers: { ...FINE, knock: 0, short: 0, near: 0 } }

    expect(weigh([liked, other]).takes[0]?.id).toBe('other')
    expect(weigh([liked, other], {}, taste).takes[0]?.id).toBe('liked')
    expect(weigh([missing, other], {}, taste).takes[0]?.id).toBe('other')
  })
})
