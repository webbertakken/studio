// Rules: audition.md, The ten; The notes: mixed the same way each time, and a mark that only compares with its ten.
import { describe, expect, it } from 'vitest'
import { castingLineOf, fileOf, listedOf } from './castingLine.fixture'
import { TheTen } from './theTen'

const ranks = (line: Parameters<typeof TheTen.mixed>[0]) =>
  TheTen.mixed(line).map(({ rank }) => rank)

describe('the order of the ten', () => {
  it('is not the order of the judge, and the same each time', () => {
    const line = castingLineOf()
    const once = ranks(line)
    expect(once).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(ranks({ ...line, shortlist: line.shortlist.toReversed() })).toEqual(once)
  })

  it('is another for another casting', () => {
    expect(ranks(castingLineOf({ id: 'other' }))).not.toEqual(ranks(castingLineOf()))
  })

  it('puts what a later pass found behind the first', () => {
    const shortlist = [listedOf(1, { take: '2a-1' }), listedOf(2), listedOf(3), listedOf(4)]
    expect(ranks(castingLineOf({ shortlist })).at(-1)).toBe(1)
  })

  it('stays as they were made when nobody judged them', () => {
    const shortlist = [3, 1, 2].map((one) => listedOf(one, { fit: null }))
    expect(ranks(castingLineOf({ shortlist, good: null }))).toEqual([3, 1, 2])
  })
})

describe('how well a sound fits beside its ten', () => {
  const { shortlist } = castingLineOf()

  it('marks the first three, the last three and those between', () => {
    expect(shortlist.map((one) => TheTen.fitOf(shortlist, one.file))).toEqual([
      ...Array.from({ length: 3 }, () => 'best'),
      ...Array.from({ length: 4 }, () => 'well'),
      ...Array.from({ length: 3 }, () => 'least'),
    ])
  })

  it('goes by the judge’s order, whatever one part of it says', () => {
    const against = shortlist.map((one, index) => ({ ...one, fit: index / 10 }))
    expect(TheTen.fitOf(against, fileOf(1))).toBe('best')
    expect(TheTen.fitOf(against, fileOf(10))).toBe('least')
    expect(TheTen.passedBy(against.toReversed(), () => true)?.rank).toBe(1)
  })

  it('counts among these alone, and gives those in a tie the same mark', () => {
    // The judge ranks every take it heard: some between these were left out, and three are a tie.
    const tied = [1, 3, 4, 9, 9, 9, 15, 20].map((rank, index) => listedOf(index + 1, { rank }))
    expect(tied.map(({ file }) => TheTen.placeOf(tied, file))).toEqual([1, 2, 3, 4, 4, 4, 7, 8])
    expect(tied.map(({ file }) => TheTen.fitOf(tied, file))).toEqual([
      'best',
      'best',
      'best',
      'well',
      'well',
      'well',
      'least',
      'least',
    ])
  })

  it('says nothing of a sound that nobody judged, or of another ten', () => {
    expect(TheTen.fitOf([listedOf(1, { rank: null, fit: null })], fileOf(1))).toBeNull()
    expect(TheTen.fitOf(shortlist, fileOf(77))).toBeNull()
  })

  it('names the best that he left', () => {
    expect(TheTen.passedBy(shortlist, ({ rank }) => rank !== 1)?.rank).toBe(2)
    expect(TheTen.passedBy(shortlist, ({ rank }) => (rank ?? 0) > 3)).toBeNull()
  })
})
