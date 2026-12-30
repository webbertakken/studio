import { describe, expect, it } from 'vitest'
import { hearingsOf, unitId, unitsOf } from './hearings'
import type { BenchCase } from './matter'

const take = (name: string, seconds = 1, brief?: string) => ({
  take: name,
  file: `audio/${name}.flac`,
  seconds,
  sha256: name,
  ...(brief === undefined ? {} : { brief }),
})

const caseOf = (id: string, brief: string, takes: BenchCase['takes']): BenchCase => ({
  id,
  task: 'music',
  suite: 'people',
  set: 'one',
  brief,
  takes,
  truth: { kind: 'held-out' },
  sure: 'made',
})

describe('what has to be heard', () => {
  it('hears a take once for each brief it stands under', () => {
    const units = unitsOf([
      caseOf('one', 'a tavern', [take('a'), take('b')]),
      caseOf('two', 'a tavern', [take('a'), take('c', 1, 'a desert')]),
      caseOf('three', 'a desert', [take('a')]),
    ])
    expect(units.map(({ sha256 }) => sha256)).toEqual(['a', 'b', 'c', 'a'])
    expect(new Set(units.map(({ key }) => key)).size).toBe(2)
  })

  it('goes on where it stopped', () => {
    const units = unitsOf([caseOf('one', 'a tavern', [take('a'), take('b')])])
    const heard = new Set(units.slice(0, 1).map(unitId))
    expect(hearingsOf(units, heard).flat()).toEqual(units.slice(1))
  })

  it('keeps a hearing within what it may hold', () => {
    const many = Array.from({ length: 30 }, (_, index) => take(`t${index}`))
    const long = Array.from({ length: 3 }, (_, index) => take(`l${index}`, 250))
    const sizes = (takes: BenchCase['takes']) =>
      hearingsOf(unitsOf([caseOf('one', 'a tavern', takes)]), new Set()).map((one) => one.length)
    expect(sizes(many)).toEqual([24, 6])
    expect(sizes(long)).toEqual([2, 1])
  })
})
