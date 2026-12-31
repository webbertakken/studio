// Rules: docs/specs/012-reports/reports.md, Points.
import { describe, expect, it } from 'vitest'
import { Ladder, pointsInWords } from './ladder'

describe('the ladder of points', () => {
  it.each([
    [0, undefined, 'Contributor'],
    [1, 'Contributor', 'Sharp Eye'],
    [10, 'Trusted Voice', 'Helping Hand'],
    [499, 'Guiding Light', 'Co-creator'],
    [500, 'Co-creator', undefined],
  ])('at %i stands at %s and leads to %s', (points, reached, next) => {
    expect(Ladder.reached(points)?.name).toBe(reached)
    expect(Ladder.next(points)?.name).toBe(next)
  })

  it('gives a medal to what one report earns, and to no sum', () => {
    expect([0, 1, 2, 3, 4].map(Ladder.medalOf)).toEqual([null, 'bronze', 'silver', 'gold', null])
    expect([pointsInWords(1), pointsInWords(2)]).toEqual(['1 point', '2 points'])
  })
})
