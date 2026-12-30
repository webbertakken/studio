import { describe, expect, it } from 'vitest'
import { pairsRight, spearman, surely, wins } from './measures'

describe('the measures of the benchmark', () => {
  it('counts a tie as half a win', () => {
    expect([wins(2, 1), wins(1, 2), wins(1, 1)]).toEqual([1, 0, 0.5])
  })

  it('counts the pairs in the right order', () => {
    expect(pairsRight([3, 1], [2, 0])).toBe(0.75)
    expect(pairsRight([1, 1], [1, 1])).toBe(0.5)
  })

  it('correlates by rank, and says nothing of what does not differ', () => {
    expect(spearman([1, 2, 30], [4, 5, 6])).toBeCloseTo(1)
    expect(spearman([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1)
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull()
  })

  it('draws whole clusters, the same way each time', () => {
    const clusters = Array.from({ length: 40 }, (_, index) => [index % 2, index % 2])
    const sure = surely(clusters)
    expect(sure).toEqual(surely(clusters))
    expect(sure?.value).toBe(0.5)
    // Forty independent clusters: about 0.5 give or take 0.155.
    expect(sure?.low).toBeGreaterThan(0.28)
    expect(sure?.low).toBeLessThan(0.4)
    expect(sure?.high).toBeGreaterThan(0.6)
  })

  it('gives few cases that came out alike the width they deserve', () => {
    // Six of six: Wilson's interval begins at 6 / (6 + 1.96 squared).
    const six = surely(Array.from({ length: 6 }, () => [1]))
    expect(six?.method).toBe('wilson')
    expect(six?.low).toBeCloseTo(0.61)
    expect(six?.high).toBeCloseTo(1)
    expect(surely([[0.4]], 'rank')).toEqual({ value: 0.4, low: -1, high: 1, method: 'whole-scale' })
  })

  it('has no interval without a cluster', () => {
    expect(surely([[], []])).toBeNull()
  })
})
