import { describe, expect, it } from 'vitest'
import { type BenchKnown, benchPush, BenchPush } from './pictureBenchmark'
import {
  generateMeasures,
  harbourCase,
  harbourModel,
  harbourPictures,
  harbourResult,
} from './pictureBenchmark.fixture'

const file = (letter: string) => `${letter.repeat(64)}.webp`
const files = { original: file('a'), raw: file('b'), composite: file('c'), matched: file('d') }
const nothing: BenchKnown = { modeOfCase: new Map(), models: new Map() }
const quay = harbourCase('removal', files)
const of = (push: Partial<BenchPush>): BenchPush => benchPush.parse(push)

describe('what is brought in', () => {
  it('reads a whole benchmark as it was written', () => {
    const whole = harbourPictures(files)

    expect(benchPush.parse(JSON.parse(JSON.stringify(whole)))).toEqual(whole)
  })

  it('takes any part alone', () => {
    expect(benchPush.parse({ models: [harbourModel('petrel')] })).toMatchObject({
      cases: [],
      results: [],
      decisions: [],
    })
  })

  it.each([
    ['a case to change without its original', { cases: [{ ...quay, original: null }] }],
    ['a case to change without a box', { cases: [{ ...quay, boxes: [] }] }],
    [
      'a case to make without its prompt',
      { cases: [harbourCase('generate', files, 0, { prompt: null })] },
    ],
    [
      'an empty box',
      {
        cases: [
          {
            ...quay,
            boxes: [{ ...quay.boxes[0], box: { left: 0.5, top: 0, right: 0.5, bottom: 1 } }],
          },
        ],
      },
    ],
    [
      'a failure without a reason',
      { results: [harbourResult(quay, 'petrel', files, { status: 'failed' })] },
    ],
    [
      'a good result without its picture',
      {
        results: [
          harbourResult(quay, 'petrel', files, {
            pictures: { raw: null, composite: null, matched: null },
            matchedMetrics: null,
          }),
        ],
      },
    ],
    [
      'matched colours without their measures',
      { results: [harbourResult(quay, 'petrel', files, { matchedMetrics: null })] },
    ],
    ['a picture that is not named by its bytes', { cases: [{ ...quay, original: 'quay.webp' }] }],
  ])('does not read %s', (_, push) => {
    expect(benchPush.safeParse(push).success).toBe(false)
  })

  it('names each picture once', () => {
    const push = of({
      cases: [quay],
      results: [harbourResult(quay, 'petrel', files), harbourResult(quay, 'gannet', files)],
    })

    expect(BenchPush.picturesOf(push)).toEqual(Object.values(files))
  })
})

describe('what a push leans on', () => {
  const model = harbourModel('petrel')

  it('may come with it, or be there already', () => {
    const results = [harbourResult(quay, 'petrel', files)]

    expect(BenchPush.refusalOf(of({ cases: [quay], models: [model], results }), nothing)).toBeNull()
    expect(
      BenchPush.refusalOf(of({ results }), {
        modeOfCase: new Map([[quay.id, 'removal']]),
        models: new Map([['petrel', model]]),
      }),
    ).toBeNull()
  })

  it.each([
    [
      'an unknown case',
      { models: [model], results: [harbourResult(quay, 'petrel', files)] },
      /no such case/,
    ],
    [
      'an unknown model',
      { cases: [quay], results: [harbourResult(quay, 'petrel', files)] },
      /no such model/,
    ],
    [
      'a model that does not take the work',
      {
        cases: [quay],
        models: [harbourModel('petrel', { modes: ['generate'] })],
        results: [harbourResult(quay, 'petrel', files)],
      },
      /does not take removal/,
    ],
    [
      'measures of other work',
      {
        cases: [quay],
        models: [model],
        results: [harbourResult(quay, 'petrel', files, { metrics: generateMeasures() })],
      },
      /not of removal/,
    ],
    [
      'a recommendation that may not ship',
      {
        models: [harbourModel('petrel', { usage: 'research-only' })],
        decisions: harbourPictures(files).decisions,
      },
      /research only/,
    ],
  ])('is refused for %s', (_, push, words) => {
    expect(BenchPush.refusalOf(of(push), nothing)).toMatch(words)
  })
})
