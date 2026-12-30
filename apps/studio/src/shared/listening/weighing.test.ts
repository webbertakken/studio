// Rules: audio-judges.md, "From answers to an order". Where a rule holds for every hearing, it is tried on many drawn
// from a fixed seed.
import { describe, expect, it } from 'vitest'
import type { HeardTake, JudgeQuestion } from '../types/audioJudge'
import { heardTake } from '../types/hearing.fixture'
import { drawn } from './drawn.fixture'
import { JudgeWeights } from './judgeWeights'
import { Weighing } from './weighing'

const QUESTIONS: readonly JudgeQuestion[] = [
  { id: 'knock', ask: 'Is it a dry knock on wood?', wants: 'yes' },
  { id: 'short', ask: 'Is it over at once?', wants: 'yes' },
  { id: 'near', ask: 'Is it close by?', wants: 'yes' },
  { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
]
const weights = JudgeWeights.of('counting-judge', 'sound')
const FINE = { knock: 0.9, short: 0.9, near: 0.9, voice: 0.1 }

const weigh = (takes: readonly HeardTake[], by: JudgeWeights = weights) =>
  Weighing.weigh({ takes }, { questions: QUESTIONS, weights: by })

/** Hearings of 1 to 40 takes with answers of every kind. */
const HEARINGS = Array.from({ length: 60 }, (_, seed) => {
  const draw = drawn(seed)
  const answers = () => Object.fromEntries(QUESTIONS.map(({ id }) => [id, draw()]))
  return Array.from({ length: 1 + Math.floor(draw() * 40) }, (_unused, index) => ({
    ...heardTake(`t${index}`, answers()),
    production: 1 + Math.round(draw() * 9),
    enjoyment: 1 + Math.round(draw() * 9),
    likeness: seed % 2 === 0 ? draw() : null,
  }))
})

describe('the fit of a take', () => {
  it('is how well it meets what was wanted, and what must not be heard counts turned round', () => {
    const [take] = weigh([heardTake('a', { knock: 1, short: 0.5, near: 1, voice: 0 })])

    expect(take).toMatchObject({ met: { knock: 1, short: 0.5, near: 1, voice: 1 }, fit: 0.875 })
    expect(take?.weakest).toBe(0.5)
  })

  it('counts every question, one that silence is given a yes to as well', () => {
    const [knocks, breathes] = [
      heardTake('knocks', FINE),
      heardTake('breathes', { ...FINE, knock: 0.7 }),
    ]

    const hearing = { silence: { knock: 0.8 }, takes: [breathes, knocks] }

    const takes = Weighing.weigh(hearing, { questions: QUESTIONS, weights })

    expect(takes.map(({ id, met }) => [id, met.knock])).toEqual([
      ['knocks', 0.9],
      ['breathes', 0.7],
    ])
  })

  it('says why: what a take meets best, and what it meets worst', () => {
    const met = { knock: 0.9, short: 0.2, near: 0.7, voice: 0.8 }

    expect(Weighing.reasonsOf({ met })).toEqual({ best: ['knock', 'voice'], worst: 'short' })
  })
})

describe('the order of a hearing', () => {
  it('stands every take that was heard once, the best first', () => {
    for (const takes of HEARINGS) {
      const weighed = weigh(takes)
      const scores = weighed.map((one) => one.score)

      expect(weighed.map((one) => one.id).toSorted()).toEqual(takes.map((one) => one.id).toSorted())
      expect(scores).toEqual(scores.toSorted((one, other) => other - one))
      for (const { fit, weakest } of weighed) {
        expect(weakest).toBeGreaterThanOrEqual(0)
        expect(fit).toBeLessThanOrEqual(1)
        expect(weakest).toBeLessThanOrEqual(fit + 1e-9)
      }
    }
  })

  it('does not hang on the order the takes came in', () => {
    for (const takes of HEARINGS) {
      const byId = (weighed: ReturnType<typeof weigh>) =>
        Object.fromEntries(weighed.map((one) => [one.id, one.score]))

      expect(byId(weigh(takes.toReversed()))).toEqual(byId(weigh(takes)))
    }
  })

  it('never puts a take lower for meeting a question better', () => {
    for (const takes of HEARINGS) {
      const [first, ...others] = takes
      if (first === undefined) continue
      const scoreOf = (weighed: ReturnType<typeof weigh>) =>
        weighed.find((one) => one.id === first.id)?.score ?? 0
      const better = { ...first, answers: { ...first.answers, knock: 1, voice: 0 } }

      expect(scoreOf(weigh([better, ...others]))).toBeGreaterThanOrEqual(
        scoreOf(weigh(takes)) - 1e-9,
      )
    }
  })

  it('holds close scores for a tie, and never one of takes farther apart than the wobble', () => {
    for (const takes of HEARINGS) {
      const byRank = Map.groupBy(weigh(takes), (one) => one.rank)
      for (const [rank, tie] of byRank) {
        const scores = tie.map((one) => one.score)
        expect(Math.max(...scores) - Math.min(...scores)).toBeLessThan(weights.wobble)
        expect(rank).toBeGreaterThan(0)
      }
    }
  })

  it('gives a take one number, whoever is heard beside it', () => {
    for (const takes of HEARINGS) {
      const together = new Map(weigh(takes).map(({ id, score }) => [id, score]))

      for (const take of takes) expect(weigh([take])[0]?.score).toBe(together.get(take.id))
    }
  })

  it('is a plain sum: of fit, of likeness itself, and of how well it is made', () => {
    const take = { ...heardTake('a', FINE), likeness: 0.4, production: 7, enjoyment: 5 }
    const [of] = weigh([take], {
      ...weights,
      fit: 1,
      likeness: 2,
      production: 0.06,
      enjoyment: 0.2,
    })

    expect(of?.score).toBeCloseTo(0.9 + 2 * 0.4 + 0.06 * 7 + 0.2 * 5)
  })

  it('goes without likeness where a hearing had no captions', () => {
    expect(weigh([{ ...heardTake('a', FINE), production: 5 }])[0]?.score).toBeCloseTo(0.9 + 0.3)
  })

  it('goes by fit before what is only well made: what misses the brief stands last', () => {
    const made = { ...heardTake('made', { ...FINE, knock: 0.1, short: 0.2 }), production: 9 }

    expect(weigh([made, heardTake('plain', FINE)]).map(({ id }) => id)).toEqual(['plain', 'made'])
  })
})

describe('good enough', () => {
  // 0.9 of its questions, 6 of 10 well made: the sum is 1.26 and twice the likeness.
  const alike = (likeness: number | null) => weigh([{ ...heardTake('a', FINE), likeness }])[0]

  it('is a line on the sum, not on the fit alone', () => {
    expect(alike(0.11)?.isGoodEnough).toBe(true)
    expect(alike(0.09)?.isGoodEnough).toBe(false)
  })

  it('is not told of a take that was not compared with what was asked', () => {
    expect(alike(null)?.isGoodEnough).toBeNull()
  })
})

describe('the row of a judge', () => {
  it('weighs songs by how pleasant they are, and sounds by how well they are made', () => {
    const [sound, song] = [weights, JudgeWeights.of('counting-judge', 'music')]

    expect([sound.production, sound.enjoyment]).toEqual([0.06, 0])
    expect([song.production, song.enjoyment]).toEqual([0, 0.2])
  })
})
