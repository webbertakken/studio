import { describe, expect, it } from 'vitest'
import {
  autoPassOf,
  benchOriginalKey,
  benchResultKey,
  BENCH_COMPOSITE_LEAKAGE,
  BENCH_MAX_DRIFT,
  passOf,
  summariseModel,
  verdictsDisagree,
  type BenchEditMetrics,
  type BenchGenerateMetrics,
  type BenchResult,
} from './bench'
import {
  parseBenchCase,
  parseBenchDecision,
  parseBenchModel,
  parseBenchResultInput,
  parseBenchVerdict,
} from './benchParsers'

const box = { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 }

const editMetrics = (overrides: Partial<BenchEditMetrics> = {}): BenchEditMetrics => ({
  kind: 'edit',
  boxes: [
    { boxId: 'mug', verdict: 'ok', placed: true, changeStrength: 30, coverage: 0.6, iou: 0.5 },
  ],
  leakage: 0.01,
  drift: 0.01,
  textureTell: null,
  ...overrides,
})

const generateMetrics = (
  overrides: Partial<BenchGenerateMetrics> = {},
): BenchGenerateMetrics => ({
  kind: 'generate',
  width: 1184,
  height: 880,
  clutter: 0.2,
  elementCount: 40,
  artefacts: [],
  ...overrides,
})

const result = (overrides: Partial<BenchResult> = {}): BenchResult => ({
  caseId: 'r1',
  modelId: 'lama',
  status: 'ok',
  error: null,
  metrics: editMetrics(),
  costUsd: 0.01,
  seconds: 2,
  runInfo: {},
  matchedMetrics: null,
  imagePath: '/x',
  compositePath: null,
  matchedPath: null,
  autoPass: true,
  matchedAutoPass: null,
  agentVerdict: null,
  agentReason: null,
  ownerVerdict: null,
  ownerNote: null,
  runAt: '2026-10-07T00:00:00Z',
  ...overrides,
})

const removalCase = {
  id: 'v1-01-mug',
  version: 'v1',
  mode: 'removal',
  tier: 'easy',
  baseKind: 'photo',
  title: 'Kitchen mug',
  source: 'photograph--easy--kitchen',
  width: 1184,
  height: 880,
  boxes: [{ id: 'mug', box, instruction: 'remove the mug', expect: 'the mug gone' }],
  sortOrder: 1,
}

describe('autoPassOf', () => {
  it('passes an edit whose boxes are ok and placed, and whose frame did not drift', () => {
    expect(autoPassOf(editMetrics())).toBe(true)
  })

  it('judges an edit like production: change outside the boxes is composited away, not failed', () => {
    expect(autoPassOf(editMetrics({ leakage: 0.4, drift: BENCH_MAX_DRIFT }))).toBe(true)
  })

  it('fails a drifted frame, which compositing cannot fix', () => {
    expect(autoPassOf(editMetrics({ drift: BENCH_MAX_DRIFT + 0.001 }))).toBe(false)
  })

  it('fails an edit with a box that is not ok or not placed', () => {
    const [first] = editMetrics().boxes
    expect(autoPassOf(editMetrics({ boxes: [{ ...first!, verdict: 'tooSmall' }] }))).toBe(false)
    expect(autoPassOf(editMetrics({ boxes: [{ ...first!, placed: false }] }))).toBe(false)
    expect(autoPassOf(editMetrics({ boxes: [] }))).toBe(false)
  })

  it('fails without metrics', () => {
    expect(autoPassOf(null)).toBe(false)
  })

  it('passes a busy, large, clean generated base', () => {
    expect(autoPassOf(generateMetrics())).toBe(true)
    expect(autoPassOf(generateMetrics({ elementCount: null }))).toBe(true)
  })

  it('fails a sparse, small, thin or flawed generated base', () => {
    expect(autoPassOf(generateMetrics({ clutter: 0.1 }))).toBe(false)
    expect(autoPassOf(generateMetrics({ elementCount: 12 }))).toBe(false)
    expect(autoPassOf(generateMetrics({ width: 700 }))).toBe(false)
    expect(autoPassOf(generateMetrics({ artefacts: ['garbled text'] }))).toBe(false)
  })
})

describe('passOf', () => {
  it('takes the owner verdict first', () => {
    expect(passOf(result({ ownerVerdict: 'fail', agentVerdict: 'pass' }))).toEqual({
      passed: false,
      source: 'owner',
    })
  })

  it('takes the agent verdict without an owner verdict', () => {
    expect(passOf(result({ agentVerdict: 'fail' }))).toEqual({ passed: false, source: 'agent' })
  })

  it('falls back on the auto pass, and a failed run never passes', () => {
    expect(passOf(result())).toEqual({ passed: true, source: 'auto' })
    expect(passOf(result({ status: 'failed', autoPass: true }))).toEqual({
      passed: false,
      source: 'auto',
    })
  })
})

describe('verdictsDisagree', () => {
  it('flags only two verdicts that differ', () => {
    expect(verdictsDisagree({ ownerVerdict: 'pass', agentVerdict: 'fail' })).toBe(true)
    expect(verdictsDisagree({ ownerVerdict: 'pass', agentVerdict: 'pass' })).toBe(false)
    expect(verdictsDisagree({ ownerVerdict: null, agentVerdict: 'fail' })).toBe(false)
  })
})

describe('summariseModel', () => {
  const cases = [
    { id: 'r1', mode: 'removal' as const },
    { id: 'r2', mode: 'removal' as const },
    { id: 'e1', mode: 'edit' as const },
  ]

  it('counts the mode only, prices each pass and averages the time', () => {
    const summary = summariseModel('lama', 'removal', cases, [
      result({ caseId: 'r1', costUsd: 0.02, seconds: 2 }),
      result({ caseId: 'r2', autoPass: false, costUsd: 0.02, seconds: 4 }),
      result({ caseId: 'e1', costUsd: 9 }),
      result({ caseId: 'r1', modelId: 'other' }),
    ])
    expect(summary).toMatchObject({
      cases: 2,
      run: 2,
      passed: 1,
      autoPassed: 1,
      failedRuns: 0,
      totalCostUsd: 0.04,
      costPerPassUsd: 0.04,
      meanSeconds: 3,
    })
  })

  it('counts the results production would composite and the drifted ones', () => {
    const summary = summariseModel('lama', 'removal', cases, [
      result({
        caseId: 'r1',
        metrics: editMetrics({ leakage: BENCH_COMPOSITE_LEAKAGE + 0.01 }),
      }),
      result({ caseId: 'r2', metrics: editMetrics({ leakage: 0.5, drift: 0.5 }), autoPass: false }),
    ])
    expect(summary).toMatchObject({ composited: 2, drifted: 1 })
  })

  it('has no cost per pass and no time without them', () => {
    const summary = summariseModel('lama', 'removal', cases, [
      result({ caseId: 'r1', status: 'failed', autoPass: false, seconds: null, costUsd: null }),
    ])
    expect(summary).toMatchObject({
      passed: 0,
      failedRuns: 1,
      costPerPassUsd: null,
      meanSeconds: null,
    })
  })

  it('counts colour-matched auto passes only when results carry them', () => {
    expect(
      summariseModel('lama', 'removal', cases, [result({ caseId: 'r1' })]).matchedAutoPassed,
    ).toBeNull()
    const summary = summariseModel('lama', 'removal', cases, [
      result({ caseId: 'r1', matchedAutoPass: true }),
      result({ caseId: 'r2', matchedAutoPass: false }),
    ])
    expect(summary.matchedAutoPassed).toBe(1)
  })

  it('counts disagreements', () => {
    const summary = summariseModel('lama', 'removal', cases, [
      result({ caseId: 'r1', agentVerdict: 'pass', ownerVerdict: 'fail' }),
    ])
    expect(summary.disagreements).toBe(1)
  })
})

describe('parseBenchCase', () => {
  it('reads a removal case', () => {
    const parsed = parseBenchCase(removalCase)
    expect(parsed.ok && parsed.value).toMatchObject({
      id: 'v1-01-mug',
      prompt: null,
      promptSource: null,
    })
  })

  it('reads a generate case with its prompt and source', () => {
    const parsed = parseBenchCase({
      ...removalCase,
      id: 'v1-g01',
      mode: 'generate',
      boxes: [],
      prompt: 'a busy flea market',
      promptSource: { url: 'https://lexica.art/prompt/1', author: 'someone' },
    })
    expect(parsed.ok && parsed.value.promptSource).toEqual({
      url: 'https://lexica.art/prompt/1',
      author: 'someone',
    })
  })

  it.each([
    ['a bad id', { id: 'Bad Id' }],
    ['an unknown mode', { mode: 'paint' }],
    ['no boxes', { boxes: [] }],
    ['four boxes', { boxes: Array.from({ length: 4 }, () => removalCase.boxes[0]) }],
    ['an empty box', { boxes: [{ ...removalCase.boxes[0], box: { ...box, right: 0.1 } }] }],
    [
      'an edge outside 0 to 1',
      { boxes: [{ ...removalCase.boxes[0], box: { ...box, right: 1.2 } }] },
    ],
    ['a prompt on a removal', { prompt: 'x' }],
    ['a tiny picture', { width: 10 }],
  ])('rejects %s', (_label, change) => {
    expect(parseBenchCase({ ...removalCase, ...change }).ok).toBe(false)
  })

  it('rejects a generate case with boxes, without a prompt, or with a non-https source', () => {
    const generate = { ...removalCase, mode: 'generate', boxes: [], prompt: 'p' }
    expect(parseBenchCase({ ...generate, boxes: removalCase.boxes }).ok).toBe(false)
    expect(parseBenchCase({ ...generate, prompt: null }).ok).toBe(false)
    expect(
      parseBenchCase({ ...generate, promptSource: { url: 'http://x.example/a', author: null } }).ok,
    ).toBe(false)
  })

  it('rejects a non-object', () => {
    expect(parseBenchCase(null)).toEqual({ ok: false, error: 'case must be an object' })
  })
})

describe('parseBenchModel', () => {
  const model = {
    id: 'flux-3',
    label: 'FLUX 3',
    provider: 'Black Forest Labs',
    route: 'hosted',
    modes: ['edit', 'removal', 'edit'],
    licence: 'BFL API terms',
    usage: 'production',
    availability: 'ready',
    priceUsd: 0.024,
    note: '',
    sortOrder: 1,
  }

  it('reads a noise floor, and none by default', () => {
    const parsed = parseBenchModel({
      ...model,
      noiseFloor: { p50: 3, p99: 19, threshold: 24, controls: 3 },
    })
    expect(parsed.ok && parsed.value.noiseFloor).toEqual({
      p50: 3,
      p99: 19,
      threshold: 24,
      controls: 3,
    })
    const plain = parseBenchModel(model)
    expect(plain.ok && plain.value.noiseFloor).toBeNull()
    expect(
      parseBenchModel({ ...model, noiseFloor: { p50: 3, p99: 300, threshold: 24, controls: 3 } })
        .ok,
    ).toBe(false)
    expect(
      parseBenchModel({ ...model, noiseFloor: { p50: 3, p99: 19, threshold: 24, controls: 0 } }).ok,
    ).toBe(false)
  })

  it('reads a model and de-duplicates its modes', () => {
    const parsed = parseBenchModel(model)
    expect(parsed.ok && parsed.value.modes).toEqual(['edit', 'removal'])
  })

  it.each([
    ['no modes', { modes: [] }],
    ['an unknown route', { route: 'cloud' }],
    ['a negative price', { priceUsd: -1 }],
    ['an unknown availability', { availability: 'maybe' }],
    ['an unknown usage', { usage: 'free' }],
  ])('rejects %s', (_label, change) => {
    expect(parseBenchModel({ ...model, ...change }).ok).toBe(false)
  })
})

describe('parseBenchResultInput', () => {
  it('reads an ok result and keeps only scalar run info', () => {
    const parsed = parseBenchResultInput({
      status: 'ok',
      error: null,
      metrics: editMetrics(),
      costUsd: 0.02,
      seconds: 3,
      runInfo: { seed: 4, prompt: 'abc', nested: { no: true } },
    })
    expect(parsed.ok && parsed.value.runInfo).toEqual({ seed: 4, prompt: 'abc' })
  })

  it('reads colour-matched metrics, and refuses generate ones there', () => {
    const parsed = parseBenchResultInput({
      status: 'ok',
      error: null,
      metrics: editMetrics(),
      matchedMetrics: editMetrics({ drift: 0.02 }),
    })
    expect(parsed.ok && parsed.value.matchedMetrics?.kind).toBe('edit')
    expect(
      parseBenchResultInput({
        status: 'ok',
        error: null,
        metrics: editMetrics(),
        matchedMetrics: generateMetrics(),
      }).ok,
    ).toBe(false)
  })

  it('reads generate metrics', () => {
    const parsed = parseBenchResultInput({ status: 'ok', error: null, metrics: generateMetrics() })
    expect(parsed.ok && parsed.value.metrics?.kind).toBe('generate')
  })

  it('reads a failure with its reason', () => {
    const parsed = parseBenchResultInput({ status: 'failed', error: 'refused', metrics: null })
    expect(parsed.ok && parsed.value).toMatchObject({ status: 'failed', error: 'refused' })
  })

  it.each([
    ['a failure without reason', { status: 'failed', error: null, metrics: null }],
    ['an ok without metrics', { status: 'ok', error: null, metrics: null }],
    ['an unknown status', { status: 'meh', metrics: null }],
    ['an unknown metrics kind', { status: 'ok', metrics: { kind: 'x' } }],
    ['leakage over 1', { status: 'ok', metrics: editMetrics({ leakage: 2 }) }],
    ['drift over 1', { status: 'ok', metrics: editMetrics({ drift: 2 }) }],
    ['no drift', { status: 'ok', metrics: { ...editMetrics(), drift: undefined } }],
    ['a negative cost', { status: 'ok', metrics: editMetrics(), costUsd: -1 }],
    ['bad generate clutter', { status: 'ok', metrics: generateMetrics({ clutter: 3 }) }],
  ])('rejects %s', (_label, input) => {
    expect(parseBenchResultInput(input).ok).toBe(false)
  })
})

describe('parseBenchVerdict', () => {
  it('reads a verdict, trims the note and clears an empty one', () => {
    expect(parseBenchVerdict({ verdict: 'pass', note: '  good  ' })).toEqual({
      ok: true,
      value: { verdict: 'pass', note: 'good' },
    })
    expect(parseBenchVerdict({ verdict: null, note: ' ' })).toEqual({
      ok: true,
      value: { verdict: null, note: null },
    })
  })

  it('rejects an unknown verdict or a long note', () => {
    expect(parseBenchVerdict({ verdict: 'up' }).ok).toBe(false)
    expect(parseBenchVerdict({ verdict: 'pass', note: 'x'.repeat(501) }).ok).toBe(false)
  })
})

describe('parseBenchDecision', () => {
  it('needs a model and reasoning', () => {
    expect(parseBenchDecision({ modelId: 'lama', reasoning: 'cheapest' }).ok).toBe(true)
    expect(parseBenchDecision({ modelId: 'lama', reasoning: '' }).ok).toBe(false)
  })
})

describe('R2 keys', () => {
  it('keeps every bench picture under the private FTD prefix', () => {
    expect(benchOriginalKey('v1', 'c')).toBe('findTheDifferences/bench/v1/cases/c/original.webp')
    expect(benchResultKey('v1', 'c', 'm')).toBe('findTheDifferences/bench/v1/results/c/m.webp')
    expect(benchResultKey('v1', 'c', 'm', 'matched')).toBe(
      'findTheDifferences/bench/v1/results/c/m.matched.webp',
    )
  })
})
