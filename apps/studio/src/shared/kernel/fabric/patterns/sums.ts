/**
 * Totals of numbers: a list summed as it is, or an amount read off each element and summed
 * (docs/specs/003-system-architecture/monorepo.md). Both add left to right from `0`, the order a
 * `reduce((total, value) => total + value, 0)` adds in, so a float total comes out the same.
 */

/** The total of `values`, added left to right from `0`; `0` for none. */
export const sum = (values: Iterable<number>): number => {
  let total = 0
  for (const value of values) total += value
  return total
}

/**
 * The total of the amount `amountOf` reads off each of `values` (given its index too), added left
 * to right from `0`; `0` for none.
 */
export const sumBy = <T>(
  values: Iterable<T>,
  amountOf: (value: T, index: number) => number,
): number => {
  let total = 0
  let index = 0
  for (const value of values) {
    total += amountOf(value, index)
    index += 1
  }
  return total
}
