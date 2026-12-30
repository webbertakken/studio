import { describe, expect, it } from 'vitest'
import { JudgeWeights } from '../../src/shared/listening/judgeWeights'
import { Weighing } from '../../src/shared/listening/weighing'
import type { WholeTake } from './answers'
import { MIXES, outcomeOf, partsOf, type Said, scoresOf } from './scoring'

const questions = [
  { id: 'dry', ask: 'Is it dry?', wants: 'yes' },
  { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
] as const
const silence = { dry: 0.2, voice: 0.1 }

const heard = (id: string, dry: number, likeness: number, enjoyment: number): WholeTake => ({
  id,
  answers: { dry, voice: 0.1 },
  likeness,
  production: 6,
  enjoyment,
  print: `${'A'.repeat(683)}=`,
  measured: { seconds: 1, loudness: -20 },
  heard: null,
  change: null,
})

const takes = ['a', 'b', 'c'].map((take) => ({ take, file: take, seconds: 1, sha256: take }))
const said = (take: WholeTake): Said => ({
  take,
  silence,
  asked: { questions: [...questions] },
  centroid: 1_000,
})

describe('scoring', () => {
  it('weighs as the studio weighs', () => {
    const all = [heard('a', 0.9, 0.1, 3), heard('b', 0.5, 0.3, 5), heard('c', 0.7, 0.2, 4)]
    const studio = new Map(
      Weighing.weigh({ silence, takes: all }, { questions, weights: JudgeWeights.even }).takes.map(
        ({ id, score }) => [id, score],
      ),
    )
    const own = scoresOf(
      all.map((take) => partsOf(said(take))),
      MIXES.even,
    )
    for (const [index, { id }] of all.entries()) expect(own[index]).toBeCloseTo(studio.get(id) ?? 0)
  })

  it('counts the pairs across groups, and whether the best stood first', () => {
    const truth = { kind: 'order', groups: [['b'], ['a', 'c']] } as const
    const groups = { ...truth, groups: truth.groups.map((group) => [...group]) }
    expect(outcomeOf({ takes }, groups, [0.3, 0.9, 0.1])).toEqual({
      right: 1,
      first: { hit: 1, chance: 1 / 3, upper: 1 },
    })
    expect(outcomeOf({ takes }, groups, [0.9, 0.5, 0.1]).right).toBe(0.5)
    expect(outcomeOf({ takes }, groups, [0.5, 0.5, 0.1]).first?.hit).toBe(0.5)
  })

  it('counts a take that was made for the brief above one that was not', () => {
    const truth = { kind: 'labels', labels: { a: 1, b: 0, c: 0 } } as const
    expect(outcomeOf({ takes }, truth, [0.5, 0.9, 0.1]).right).toBe(0.5)
  })

  it('counts a tie of a pair as half', () => {
    const truth = { kind: 'pair', better: 'a', worse: 'b' } as const
    expect(outcomeOf({ takes }, truth, [0.5, 0.5]).right).toBe(0.5)
    expect(outcomeOf({ takes }, truth, [0.6, 0.5]).right).toBe(1)
  })

  it('correlates with what people rated', () => {
    const ratings = {
      a: { quality: 1, fit: 3 },
      b: { quality: 2, fit: 2 },
      c: { quality: 3, fit: 1 },
    }
    const truth = { kind: 'ratings', raters: 1, scale: 5, ratings } as const
    const told = outcomeOf({ takes }, truth, [0.1, 0.2, 0.3])
    expect(told.right).toBeCloseTo(1)
    expect(told.fits).toBeCloseTo(-1)
  })

  it('tells nothing of a case that is held out', () => {
    expect(outcomeOf({ takes }, { kind: 'held-out' }, [1, 2, 3])).toEqual({ right: null })
  })
})
