// Rules: castings.md, "What it learns": nothing before 15 comparisons over three moments, and then half as much as fit
// at most.
import { describe, expect, it } from 'vitest'
import { drawn } from './drawn.fixture'
import { type Screen, Taste } from './taste'

const printTowards = (draw: () => number, way: number): Float32Array => {
  const print = Float32Array.from(
    { length: 512 },
    (_, at) => draw() - 0.5 + (at % 4 === way ? 1 : 0),
  )
  const length = Math.hypot(...print)
  return print.map((one) => one / length)
}

/** Screens of ten of which somebody who likes what points to `0` keeps three. */
const screensOf = (count: number, moments = count): readonly Screen[] => {
  const draw = drawn(count)
  return Array.from({ length: count }, (_, index) => ({
    moment: `m${index % moments}`,
    kept: Array.from({ length: 3 }, () => printTowards(draw, 0)),
    passed: Array.from({ length: 7 }, () => printTowards(draw, 2)),
  }))
}

describe('the taste of a person', () => {
  it('says nothing before it has seen enough, or enough moments', () => {
    expect(Taste.learn([]).share).toBe(0)
    expect(Taste.learn(screensOf(2)).share).toBe(0)
    expect(Taste.learn(screensOf(9, 2)).share).toBe(0)
  })

  it('counts a screen of ten with three kept as seven, and grows to half the weight of fit', () => {
    const shares = [3, 5, 9, 40].map((count) => Taste.learn(screensOf(count)))

    expect(shares[0]?.comparisons).toBeCloseTo(21)
    expect(shares.map(({ share }) => share)).toEqual(
      shares.map(({ share }) => share).toSorted((one, other) => one - other),
    )
    expect(shares[0]?.share).toBeGreaterThan(0)
    expect(shares.at(-1)?.share).toBe(0.5)
  })

  it('tells takes he never heard apart as he would', () => {
    const taste = Taste.learn(screensOf(4))
    const draw = drawn(99)
    const pairs = Array.from({ length: 50 }, () => [printTowards(draw, 0), printTowards(draw, 2)])

    const right = pairs.filter(
      ([liked, other]) => liked && other && taste.of(liked) > taste.of(other),
    )

    expect(right.length).toBeGreaterThanOrEqual(45)
  })

  it('learns nothing from a screen where all were kept, or none', () => {
    const [screen] = screensOf(1)
    if (screen === undefined) throw new Error('no screen')

    expect(
      Taste.learn([
        { ...screen, passed: [] },
        { ...screen, kept: [] },
      ]).comparisons,
    ).toBe(0)
  })
})
