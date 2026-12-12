import { fnv1a32 } from '../hash/fnv1a32'
import { atOrThrow } from '../patterns/Indexed'

/**
 * The platform's seeded random source (mulberry32): the same seed gives the same sequence on every
 * runtime, so a match, a daily, a generator or a synthesised asset replays exactly. The one copy of
 * the algorithm; a dialect gate keeps it the only one.
 */

/** 2^32: a 32-bit draw over it is a value in [0, 1). */
export const UINT32_RANGE = 4_294_967_296
/** mulberry32's increment. */
const MULBERRY32_INCREMENT = 0x6d_2b_79_f5

/** One draw and the state after it. */
export type SeededStep = { readonly value: number; readonly state: number }

/**
 * One mulberry32 draw from a state, purely, for a game that keeps the state in its own state (a
 * snapshot restores it). A state is any number; it is read as an unsigned 32-bit integer, so a
 * state stored signed draws the same. The state after is unsigned.
 */
const step = (state: number): SeededStep => {
  const advanced = (state + MULBERRY32_INCREMENT) >>> 0
  let mixed = Math.imul(advanced ^ (advanced >>> 15), 1 | advanced)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return { value: ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE, state: advanced }
}

export type SeededRandom = {
  /** The next value in [0, 1). */
  readonly next: () => number
  /** The next integer in [0, maxExclusive): `floor(next() * maxExclusive)`; a RangeError below 1. */
  readonly int: (maxExclusive: number) => number
  /** The next real in [min, max). */
  readonly between: (min: number, max: number) => number
  /** The next standard normal variate, from two draws ({@link standardNormal}). */
  readonly normal: () => number
  /** The items in an order drawn from this stream ({@link shuffle}). */
  readonly shuffle: <Item>(items: ReadonlyArray<Item>) => Item[]
  /** An independent stream for a label: mulberry32(seed XOR fnv1a32(label)). */
  readonly fork: (label: string) => SeededRandom
}

/**
 * A standard normal variate (Box–Muller) from two draws in [0, 1): the first sets the radius, the
 * second the angle. Takes any `() => number`, so a game that passes a bare draw shares the formula.
 */
const standardNormal = (draw: () => number): number => {
  const radius = Math.sqrt(-2 * Math.log(1 - draw()))
  return radius * Math.cos(2 * Math.PI * draw())
}

/**
 * The items in an order drawn from `draw`, a uniform source in [0, 1): Fisher–Yates from the last
 * index down, `j = floor(draw() x (i + 1))`, one draw per swap, uniform over every order. Returns a
 * copy; the items stay as they were. Takes any `() => number`, so a crypto-strength source or a
 * game's own stream shuffles the same way; a source that returns its upper bound stays in range.
 */
const shuffle = <Item>(items: ReadonlyArray<Item>, draw: () => number): Item[] => {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.min(index, Math.floor(draw() * (index + 1)))
    const held = atOrThrow(result, index, 'the shuffled items')
    result[index] = atOrThrow(result, swapIndex, 'the shuffled items')
    result[swapIndex] = held
  }
  return result
}

/** A stream from a seed, read as an unsigned 32-bit integer. */
const create = (seed: number): SeededRandom => {
  let state = seed >>> 0
  const next = (): number => {
    const drawn = step(state)
    state = drawn.state
    return drawn.value
  }
  return {
    next,
    int: (maxExclusive) => {
      if (!Number.isInteger(maxExclusive) || maxExclusive < 1) {
        throw new RangeError(
          `SeededRandom.int needs a whole number of at least 1, got ${maxExclusive}`,
        )
      }
      return Math.floor(next() * maxExclusive)
    },
    between: (min, max) => min + next() * (max - min),
    normal: () => standardNormal(next),
    shuffle: (items) => shuffle(items, next),
    fork: (label) => create((seed ^ fnv1a32(label)) >>> 0),
  }
}

export const SeededRandom = { create, step, standardNormal, shuffle } as const
