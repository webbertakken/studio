import { describe, expect, it } from 'vitest'
import { judgeBenchmark, JudgeBenchmark } from './judgeBenchmark'
import { harbourBenchmark } from './judgeBenchmark.fixture'

const FILE = `${'a'.repeat(64)}.flac`
const whole = harbourBenchmark({ files: [FILE] })

describe('a benchmark as it is written', () => {
  it('reads with its takes named by a path, and without what nobody here asks for', () => {
    const written = {
      ...whole,
      matter: { cases: 1 },
      cases: whole.cases.map((one) => ({
        ...one,
        takes: one.takes.map((take) => ({ ...take, file: `audio/${take.file}` })),
      })),
    }

    expect(judgeBenchmark.parse(written)).toEqual(whole)
  })

  it('refuses a take that is named by anything but its bytes', () => {
    const [first] = whole.cases
    const takes = [{ take: 'a', file: '../numbers.json', seconds: 1, brief: 'brief-0' }]

    expect(judgeBenchmark.safeParse({ ...whole, cases: [{ ...first, takes }] }).success).toBe(false)
  })
})

describe('the cases of a test', () => {
  it('are those its scores tell of, with the briefs they name alone', () => {
    const [first, second, third, fourth, ...others] = whole.cases
    if (!first || !second || !third || !fourth) throw new Error('no cases')
    const cases = [
      { ...first, isAside: true },
      { ...second, sure: 'inferred' },
      { ...third, truth: { kind: 'held-out' as const } },
      fourth,
    ]

    const own = JudgeBenchmark.casesByTest({ ...whole, cases }).get('sound-webber')

    expect(own?.cases).toEqual([fourth])
    expect(Object.keys(own?.briefs ?? {})).toEqual([fourth.takes[0]?.brief])
    expect(others.length).toBeGreaterThan(0)
  })

  it('stand apart for what people rated and what they voted for', () => {
    expect(JudgeBenchmark.testOf({ suite: 'people', set: 'people-votes' })).toBe('people-votes')
    expect(JudgeBenchmark.testOf({ suite: 'webber', set: 'webber-five' })).toBe('webber')
  })

  it('name each file once', () => {
    expect(JudgeBenchmark.filesOf(whole)).toEqual([FILE])
  })
})
