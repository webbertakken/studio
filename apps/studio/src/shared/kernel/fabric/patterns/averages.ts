/**
 * Averages of numbers: the mean and the median (docs/specs/003-system-architecture/monorepo.md).
 * Both are `undefined` for nothing, so each caller names what an empty list means to it.
 */

/** The total of `values` over their count, added left to right as `sum` adds; `undefined` for none. */
export const mean = (values: Iterable<number>): number | undefined => {
  let total = 0
  let count = 0
  for (const value of values) {
    total += value
    count += 1
  }
  return count === 0 ? undefined : total / count
}

/**
 * The middle of `values` in numeric order, or the mean of the two middle ones for an even count;
 * `undefined` for none. The input is left as it was.
 */
export const median = (values: Iterable<number>): number | undefined => {
  // A typed array sorts numerically and natively, with no comparator call per comparison.
  const sorted = Float64Array.from(values)
  sorted.sort()
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle]
  if (upper === undefined) return undefined
  if (sorted.length % 2 === 1) return upper
  const lower = sorted[middle - 1] ?? upper
  return (lower + upper) / 2
}
