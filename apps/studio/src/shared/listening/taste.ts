/**
 * What one person likes, learned from takes that were shown together (docs/specs/010-audition/castings.md, What it
 * learns): a small preference on their prints, which starts at nothing and says nothing until it has seen enough.
 */

/** Some takes a person kept and some he passed over, on one screen of one moment. */
export type Screen = {
  readonly moment: string
  readonly kept: readonly Float32Array[]
  readonly passed: readonly Float32Array[]
}

export type Taste = {
  /** How much it weighs beside the fit, as a share of the weight of the fit; 0 while it says nothing. */
  readonly share: number
  /** The comparisons it learned from. A screen's pairs lean on each other, so it counts for less than its pairs. */
  readonly comparisons: number
  /** How much he likes a take of this print: more is better, and only the order means anything. */
  readonly of: (print: Float32Array) => number
}

const BEGINS = { comparisons: 15, moments: 3 } as const
const FULL_AT = 60
const LEAST_SHARE = 0.25
const MOST_SHARE = 0.5
/** So many numbers a print is folded into: with few picks, 512 would learn each take by heart. */
const DIMENSIONS = 20
/** How strongly everything is held to nothing, in comparisons. */
const PRIOR = 4
const STEPS = 200
const RATE = 0.5

/** A sign and a place for each number of a print, always the same: a fold that keeps what is near together near. */
const foldOf = (index: number): { readonly place: number; readonly sign: 1 | -1 } => {
  const mixed = Math.imul(index + 1, 0x9e3779b1) >>> 0
  return { place: mixed % DIMENSIONS, sign: (mixed >>> 16) & 1 ? 1 : -1 }
}

const folded = (print: Float32Array): readonly number[] => {
  const sums = Array.from({ length: DIMENSIONS }, () => 0)
  for (const [index, value] of print.entries()) {
    const { place, sign } = foldOf(index)
    sums[place] = (sums[place] ?? 0) + sign * value
  }
  return sums
}

const dot = (one: readonly number[], other: readonly number[]): number =>
  one.reduce((sum, value, index) => sum + value * (other[index] ?? 0), 0)

type Pair = { readonly apart: readonly number[]; readonly weight: number }

/** Every kept take against every passed one; all pairs of a screen weigh as much as its larger side has takes. */
const pairsOf = ({ kept, passed }: Screen): readonly Pair[] => {
  const [likes, others] = [kept.map(folded), passed.map(folded)]
  const weight = 1 / Math.max(1, Math.min(kept.length, passed.length))
  return likes.flatMap((like) =>
    others.map((other) => ({ apart: like.map((value, at) => value - (other[at] ?? 0)), weight })),
  )
}

/** The preference under which the pairs are likeliest, held to nothing by the prior. */
const learned = (pairs: readonly Pair[]): readonly number[] => {
  const whole = pairs.reduce((sum, { weight }) => sum + weight, 0) + PRIOR
  let likes: readonly number[] = Array.from({ length: DIMENSIONS }, () => 0)
  for (let step = 0; step < STEPS; step++) {
    const slope = likes.map((value) => -PRIOR * value)
    for (const { apart, weight } of pairs) {
      const surprise = weight / (1 + Math.exp(dot(likes, apart)))
      for (const [at, value] of apart.entries()) slope[at] = (slope[at] ?? 0) + surprise * value
    }
    likes = likes.map((value, at) => value + (RATE * (slope[at] ?? 0)) / whole)
  }
  return likes
}

const shareOf = (comparisons: number, moments: number): number => {
  if (comparisons < BEGINS.comparisons || moments < BEGINS.moments) return 0
  const way = Math.min(1, (comparisons - BEGINS.comparisons) / (FULL_AT - BEGINS.comparisons))
  return LEAST_SHARE + (MOST_SHARE - LEAST_SHARE) * way
}

const learn = (screens: readonly Screen[]): Taste => {
  const told = screens.filter(({ kept, passed }) => kept.length > 0 && passed.length > 0)
  const comparisons = told.reduce(
    (sum, { kept, passed }) => sum + Math.max(kept.length, passed.length),
    0,
  )
  const likes = learned(told.flatMap(pairsOf))
  return {
    share: shareOf(comparisons, new Set(told.map(({ moment }) => moment)).size),
    comparisons,
    of: (print) => dot(likes, folded(print)),
  }
}

export const Taste = { learn } as const
