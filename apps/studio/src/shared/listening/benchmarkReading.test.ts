// Rules: audio-judges.md, "Benchmark": what a person reads off it, and that few cases never look sure.
import { describe, expect, it } from 'vitest'
import { BenchmarkReading } from './benchmarkReading'
import type { BenchScore } from './judgeBenchmark'
import { harbourBenchmark } from './judgeBenchmark.fixture'

const whole = harbourBenchmark({ files: [`${'a'.repeat(64)}.flac`] })
const SCORE: BenchScore = {
  by: 'gull',
  mix: 'sum',
  task: 'sound',
  suite: 'right-place',
  set: null,
  cases: 100,
  unheard: 0,
  measure: 'pairs',
  right: { value: 0.8, low: 0.74, high: 0.86 },
  fits: null,
}
const read = (...scores: readonly Partial<BenchScore>[]) =>
  BenchmarkReading.testsOf(
    { ...whole, scores: scores.map((one) => ({ ...SCORE, ...one })) },
    'sound',
  )
const markOf = (score: Partial<BenchScore>) => read(score)[0]?.marks.get('gull')

describe('how many a judge gets right of ten', () => {
  it('is a range, never narrower than what so many cases leave open', () => {
    expect(markOf({})).toMatchObject({ low: 7, high: 9, sure: 'sure' })
    expect(markOf({ right: { value: 0.8, low: 0.8, high: 0.8 } })).toMatchObject({
      low: 7,
      high: 9,
    })
    expect(markOf({ right: { value: 0.8, low: 0.6, high: 0.95 } })).toMatchObject({
      low: 6,
      high: 10,
    })
  })

  it('keeps its width when every one of a few cases came out right', () => {
    const right = { value: 1, low: 1, high: 1 }

    expect(markOf({ cases: 6, right })).toMatchObject({ low: 6, high: 10 })
    expect(markOf({ cases: 3, right })).toMatchObject({ low: 4, high: 10, sure: 'luck' })
  })

  it('may be luck as soon as the five of a coin are in it', () => {
    expect(markOf({ cases: 20, right: { value: 0.7, low: 0.6, high: 0.8 } })?.sure).toBe('luck')
  })

  it('never looks sure of a judge that heard a part alone', () => {
    for (let value = 0; value <= 1; value += 0.05)
      for (const cases of [6, 30, 300])
        expect(
          markOf({ cases, unheard: 1, right: { value, low: value, high: value } })?.sure,
        ).not.toBe('sure')
    expect(markOf({ cases: 6, unheard: 19, right: { value: 1, low: 1, high: 1 } })).toMatchObject({
      sure: 'part',
      heard: 6,
      of: 25,
    })
  })

  it('stays between none and ten', () => {
    expect(markOf({ cases: 2, right: { value: 0, low: 0, high: 0 } })?.low).toBe(0)
    expect(markOf({ cases: 2, right: { value: 1, low: 1, high: 1 } })?.high).toBe(10)
  })
})

describe('marks that run like those of people', () => {
  const rated = (value: number, cases: number) =>
    markOf({
      suite: 'people',
      set: 'people-sound',
      measure: 'rank',
      cases,
      right: { value: 0, low: 0, high: 0 },
      fits: { value, low: value, high: value },
    })

  it('go by how well it fits, with chance in the middle', () => {
    expect(rated(0.5, 15)).toMatchObject({ low: 6, high: 9, sure: 'sure' })
    expect(rated(0.3, 7)?.sure).toBe('luck')
  })
})

describe('the tests of a benchmark', () => {
  it('begin with what the owner took, and end with those nobody foresaw', () => {
    const tests = read({ suite: 'night-ferries' }, { suite: 'wrong-words' }, { suite: 'webber' })

    expect(tests.map(({ id }) => id)).toEqual(['webber', 'wrong-words', 'night-ferries'])
  })

  it('are told of the whole suite where it was measured, and of its one set else', () => {
    const one = { suite: 'webber', set: 'webber-five', cases: 10 }

    expect(read(one, { suite: 'webber' })[0]?.cases).toBe(100)
    expect(read(one)[0]?.cases).toBe(10)
  })

  it('name the best rule that hears nothing, when it beats a coin', () => {
    const rule = (mix: string, value: number) => ({
      by: 'rival',
      mix,
      right: { value, low: value, high: value },
    })

    expect(read({}, rule('length', 0.58), rule('dullness', 0.72))[0]?.rule).toEqual({
      id: 'dullness',
      right: 7,
    })
    expect(read({}, rule('length', 0.53))[0]?.rule).toBeNull()
  })

  it('leave out how else a judge was weighed, and one that heard none of it', () => {
    expect(read({ mix: 'judge' }, { by: 'foghorn', cases: 0 })[0]?.marks.size).toBe(0)
  })
})

describe('the judges of a benchmark', () => {
  it('stand with the chosen one first, without those that were never run', () => {
    const judges = BenchmarkReading.judgesOf(whole, 'sound', 'gull')

    expect(judges.map(({ model }) => model)).toEqual(['gull', 'harbour-ear', 'foghorn'])
  })
})
