/** The measures of the benchmark: how far an order is right, and how sure that number is. */

export type Interval = {
  readonly value: number
  readonly low: number
  readonly high: number
  /** How it was found: see `surely`. */
  readonly method: 'bootstrap' | 'wilson' | 'whole-scale'
}

/** What is measured: a share of 0 to 1, or a correlation of -1 to 1. */
export type Scale = 'share' | 'rank'

/** Whether `better` stands above `worse`: 1, 0, or a half for a tie. */
export const wins = (better: number, worse: number): number =>
  better === worse ? 0.5 : better > worse ? 1 : 0

export const mean = (numbers: readonly number[]): number =>
  numbers.length === 0 ? Number.NaN : numbers.reduce((sum, one) => sum + one, 0) / numbers.length

/** The share of pairs of one of each in the right order: 0.5 is chance. */
export const pairsRight = (above: readonly number[], below: readonly number[]): number =>
  mean(above.flatMap((one) => below.map((other) => wins(one, other))))

const ranksOf = (values: readonly number[]): readonly number[] =>
  values.map(
    (value) =>
      values.filter((other) => other < value).length +
      (values.filter((other) => other === value).length + 1) / 2,
  )

/** Spearman's correlation of ranks; null when one side does not differ. */
export const spearman = (ones: readonly number[], others: readonly number[]): number | null => {
  const [left, right] = [ranksOf(ones), ranksOf(others)]
  const [middleLeft, middleRight] = [mean(left), mean(right)]
  const sum = (of: (index: number) => number) => left.reduce((all, _, index) => all + of(index), 0)
  const off = (index: number) =>
    [(left[index] ?? 0) - middleLeft, (right[index] ?? 0) - middleRight] as const
  const spread = Math.sqrt(sum((i) => off(i)[0] ** 2) * sum((i) => off(i)[1] ** 2))
  return spread === 0 ? null : sum((i) => off(i)[0] * off(i)[1]) / spread
}

/** A small generator with a seed, so that an interval is the same each time it is worked out. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
}

const DRAWS = 2_000

/** Of a normal curve, for 95 of 100. */
const Z = 1.96

/** Wilson's interval of a share that was seen in `count` cases: it has a width even when all came out alike. */
const wilson = (share: number, count: number): Interval => {
  const below = 1 + Z ** 2 / count
  const middle = (share + Z ** 2 / (2 * count)) / below
  const half = (Z / below) * Math.sqrt((share * (1 - share)) / count + Z ** 2 / (4 * count ** 2))
  return { value: share, low: middle - half, high: middle + half, method: 'wilson' }
}

/**
 * The mean of the clusters with the interval that holds 95 of 100 draws of them. Takes of one case, and cases of one
 * brief, are not independent, so whole clusters are drawn. Where all clusters came out alike every draw is the same,
 * which says nothing of how few they are: a share then has Wilson's interval, and a correlation its whole scale.
 */
export const surely = (
  clusters: readonly (readonly number[])[],
  scale: Scale = 'share',
): Interval | null => {
  const held = clusters.filter((cluster) => cluster.length > 0)
  if (held.length === 0) return null
  const value = mean(held.flat())
  if (new Set(held.map(mean)).size === 1) {
    return scale === 'share'
      ? wilson(value, held.length)
      : { value, low: -1, high: 1, method: 'whole-scale' }
  }
  const random = seeded(held.length)
  const draws = Array.from({ length: DRAWS }, () =>
    mean(Array.from(held, () => held[Math.floor(random() * held.length)] ?? []).flat()),
  ).toSorted((one, other) => one - other)
  return {
    value,
    low: draws[Math.floor(DRAWS * 0.025)] ?? Number.NaN,
    high: draws[Math.ceil(DRAWS * 0.975) - 1] ?? Number.NaN,
    method: 'bootstrap',
  }
}
