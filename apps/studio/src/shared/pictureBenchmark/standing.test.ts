import { describe, expect, it } from 'vitest'
import type { BenchMetrics, BenchResult, OwnerSaid, ShownResult } from './pictureBenchmark'
import {
  editMeasures,
  generateMeasures,
  harbourCase,
  harbourResult,
} from './pictureBenchmark.fixture'
import { pairOf, passes, passesMeasures, standingOf } from './standing'

const file = (letter: string) => `${letter.repeat(64)}.webp`
const files = { original: file('a'), raw: file('b'), composite: file('c'), matched: file('d') }
const silent: OwnerSaid = { verdict: null, note: null }
const result = (told: Partial<BenchResult> = {}, owner = silent): ShownResult => ({
  ...harbourResult(harbourCase('removal', files), 'petrel', files, told),
  owner,
})
const [gull] = editMeasures().boxes
if (gull === undefined) throw new Error('the fixture has a box')

describe('the measures alone', () => {
  it.each<[string, BenchMetrics | null, boolean]>([
    ['nothing measured', null, false],
    ['a change in its box', editMeasures(), true],
    ['no box at all', editMeasures({ boxes: [] }), false],
    [
      'a change that was clipped',
      editMeasures({ boxes: [{ ...gull, verdict: 'clipped' }] }),
      false,
    ],
    ['a change beside its box', editMeasures({ boxes: [{ ...gull, placed: false }] }), false],
    ['much changed elsewhere, which does not ship', editMeasures({ leakage: 0.9 }), true],
    ['a frame just still enough', editMeasures({ drift: 0.2 }), true],
    ['a frame that moved', editMeasures({ drift: 0.21 }), false],
    ['a busy scene', generateMeasures(), true],
    ['a scene nobody counted', generateMeasures({ elementCount: null }), true],
    ['a scene just busy enough', generateMeasures({ clutter: 0.13, elementCount: 20 }), true],
    ['a sparse scene', generateMeasures({ clutter: 0.12 }), false],
    ['a scene with little to see', generateMeasures({ elementCount: 19 }), false],
    ['a small picture', generateMeasures({ height: 767 }), false],
    ['garbled letters', generateMeasures({ artefacts: ['garbled letters'] }), false],
  ])('%s', (_, metrics, isPassed) => {
    expect(passesMeasures(metrics)).toBe(isPassed)
  })
})

describe('the word that counts', () => {
  const fail = { verdict: 'fail', reason: null } as const

  it('is the owner’s before the agent’s, and the agent’s before the measures’', () => {
    expect(passes(result({ agent: null }, silent))).toBe(false)
    expect(passes(result({ agent: null, metrics: editMeasures() }, silent))).toBe(true)
    expect(passes(result({ agent: fail, metrics: editMeasures() }, silent))).toBe(false)
    expect(passes(result({ agent: fail }, { verdict: 'pass', note: null }))).toBe(true)
  })

  it('is no for a run that failed and that nobody judged', () => {
    expect(passes(result({ status: 'failed', agent: null, metrics: editMeasures() }))).toBe(false)
  })
})

describe('how a model stands', () => {
  it('counts what passed, what it cost and where the two disagree', () => {
    const own = [
      result({ costUsd: 0.02, seconds: 4, metrics: editMeasures({ leakage: 0.2, drift: 0.3 }) }),
      result({ costUsd: 0.04, seconds: null }, { verdict: 'fail', note: 'a smear' }),
      result({
        costUsd: null,
        seconds: 8,
        agent: null,
        status: 'failed',
        metrics: null,
        matchedMetrics: null,
      }),
    ]

    expect(standingOf(own)).toEqual({
      run: 3,
      passed: 1,
      measured: 0,
      measuredMatched: 2,
      failedRuns: 1,
      composited: 1,
      drifted: 1,
      disagreements: 1,
      costPerPassUsd: 0.06,
      meanSeconds: 6,
    })
  })

  it('has no price without a pass, and no time without a run', () => {
    expect(standingOf([])).toMatchObject({
      run: 0,
      measuredMatched: null,
      costPerPassUsd: null,
      meanSeconds: null,
    })
  })
})

describe('the two that are compared', () => {
  const model = (id: string, passed: number, run = 8) => ({ id, standing: { run, passed } })
  const models = [model('gannet', 3), model('petrel', 5), model('puffin', 0, 0)]
  const none = { reference: null, other: null }

  it('are the one at work and the recommended one', () => {
    expect(pairOf(models, none, { chosen: 'gannet', recommended: 'petrel' })).toEqual({
      reference: 'gannet',
      other: 'petrel',
    })
  })

  it('are the best other one when the recommended one is at work', () => {
    expect(pairOf(models, none, { chosen: 'petrel', recommended: 'petrel' })).toEqual({
      reference: 'petrel',
      other: 'gannet',
    })
  })

  it('are those that were asked for, when the studio knows them', () => {
    const at = { chosen: 'gannet', recommended: 'petrel' }

    expect(pairOf(models, { reference: 'puffin', other: 'gannet' }, at)).toEqual({
      reference: 'puffin',
      other: 'gannet',
    })
    expect(pairOf(models, { reference: 'auk', other: 'auk' }, at)).toEqual({
      reference: 'gannet',
      other: 'petrel',
    })
  })

  it('may be fewer than two', () => {
    const nobody = { chosen: null, recommended: null }

    expect(pairOf([], none, nobody)).toEqual(none)
    expect(pairOf([model('petrel', 1)], none, nobody)).toEqual({ reference: 'petrel', other: null })
  })
})
