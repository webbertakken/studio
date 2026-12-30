import { describe, expect, it } from 'vitest'
import type { WholeTake } from './answers'
import { outcomeOf, partsOf, type Said, scoresOf } from './scoring'

const questions = [
  { id: 'dry', ask: 'Is it dry?', wants: 'yes' },
  { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
] as const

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
  asked: { questions: [...questions] },
  centroid: 1_000,
})

describe('scoring', () => {
  it('counts every question alike, whatever silence gave', () => {
    const { fit, weakest } = partsOf(said(heard('a', 0.7, 0.1, 3)))
    expect(fit).toBeCloseTo((0.7 + 0.9) / 2)
    expect(weakest).toBeCloseTo(0.7)
  })

  it('weighs likeness by its place, and its cosine by itself', () => {
    const parts = [heard('a', 0.5, 0.1, 3), heard('b', 0.5, 0.11, 3), heard('c', 0.5, 0.5, 3)].map(
      (take) => partsOf(said(take)),
    )
    expect(scoresOf(parts, { likeness: 1 })).toEqual([0, 0.5, 1])
    expect(scoresOf(parts, { cosine: 2 })).toEqual([0.2, 0.22, 1])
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
    const truth = { kind: 'ratings' as const, raters: 1, scale: [1, 5], ratings }
    const told = outcomeOf({ takes }, truth, [0.1, 0.2, 0.3])
    expect(told.right).toBeCloseTo(1)
    expect(told.fits).toBeCloseTo(-1)
  })

  it('tells nothing of a case that is held out', () => {
    expect(outcomeOf({ takes }, { kind: 'held-out' }, [1, 2, 3])).toEqual({ right: null })
  })
})
