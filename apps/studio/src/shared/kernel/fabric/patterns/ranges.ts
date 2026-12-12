/**
 * Runs of whole numbers: the indices of a list, a row of cells, the seats around a table
 * (docs/specs/003-system-architecture/monorepo.md).
 */

/** The indices of `count` things, `0` up to `count - 1`; none for a count below one. */
export const indices = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => index)

/** The whole numbers from `first` to `last`, both included; none when `last` comes before `first`. */
export const inclusiveRange = (first: number, last: number): number[] =>
  Array.from({ length: Math.max(0, last - first + 1) }, (_, offset) => first + offset)
