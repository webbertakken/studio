import { describe, expect, it } from 'vitest'
import {
  editMeasures,
  generateMeasures,
  harbourCase,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark.fixture'
import { type Check, checksOf, tallyOf } from './checks'

const file = `${'a'.repeat(64)}.webp`
const files = { original: file, raw: file, composite: file, matched: file }
const quay = harbourCase('removal', files)
const made = harbourCase('generate', files)
const [gull] = editMeasures().boxes
if (gull === undefined) throw new Error('the fixture has a box')
const named = (checks: readonly Check[], id: string) => checks.find((one) => one.id === id)

describe('the checks of a change', () => {
  it('are its boxes by what was expected, then the rest of the picture', () => {
    const checks = checksOf(editMeasures({ textureTell: 1.25 }), quay)

    expect(checks.map(({ title, isPassed }) => [title, isPassed])).toEqual([
      ['1. the gull gone, bollard whole', true],
      ['The rest stays in its place', true],
      ['Changed outside the boxes', null],
      ['Grain', null],
    ])
    expect(checks[0]?.box?.id).toBe('gull')
    expect(checks[0]?.numbers).toEqual([
      ['Strength', '31.4'],
      ['Of the box', '62%'],
      ['Overlap', '0.55'],
    ])
    expect(tallyOf(checks)).toEqual({ all: 2, passed: 2 })
  })

  it.each([
    [{ ...gull, verdict: 'clipped' }, 'The change runs into the edge of what would ship.'],
    [
      { ...gull, placed: false },
      'The change sits in the box and fills enough of it. It sits beside the box.',
    ],
    [{ ...gull, verdict: 'misplaced', placed: false }, 'The change sits beside the box.'],
    [{ ...gull, verdict: 'melted' }, 'melted'],
  ])('say what is wrong with a box', (measured, found) => {
    const check = named(checksOf(editMeasures({ boxes: [measured] }), quay), 'gull')

    expect(check).toMatchObject({ isPassed: false, found })
  })

  it('name a box that the case no longer has by its id', () => {
    const [check] = checksOf(editMeasures({ boxes: [{ ...gull, boxId: 'auk' }] }), quay)

    expect(check).toMatchObject({ title: 'auk', box: null })
  })

  it('tell a picture that moved from one that changed elsewhere', () => {
    const checks = checksOf(editMeasures({ drift: 0.4, leakage: 0.5 }), quay)

    expect(named(checks, 'frame')).toMatchObject({
      isPassed: false,
      found: 'The whole picture moved.',
    })
    expect(named(checks, 'outside')).toMatchObject({
      isPassed: null,
      found: 'It changed more than it was asked to. That would not ship.',
    })
  })
})

describe('the checks of a picture made from words', () => {
  it('pass a busy, large and clean one', () => {
    expect(tallyOf(checksOf(generateMeasures(), made))).toEqual({ all: 4, passed: 4 })
  })

  it('say what is wrong with any other', () => {
    const checks = checksOf(
      generateMeasures({
        clutter: 0.05,
        elementCount: 7,
        height: 512,
        artefacts: ['garbled letters', 'a melted hand'],
      }),
      made,
    )

    expect(checks.map(({ isPassed, found }) => [isPassed, found])).toEqual([
      [false, 'The scene is too sparse.'],
      [false, '7 were counted.'],
      [false, '1184 × 512 pixels.'],
      [false, 'garbled letters, a melted hand.'],
    ])
  })

  it('hold nothing against one that nobody counted', () => {
    const checks = checksOf(generateMeasures({ elementCount: null }), made)

    expect(named(checks, 'things')).toMatchObject({
      isPassed: null,
      found: 'Nobody counted them yet.',
    })
    expect(tallyOf(checks)).toEqual({ all: 3, passed: 3 })
  })
})

it('has no check where nothing was measured', () => {
  expect(checksOf(null, quay)).toEqual([])
})
