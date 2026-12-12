/**
 * Lists cut into runs of a fixed size (docs/specs/003-system-architecture/monorepo.md): a batch of
 * writes, a page of keys or an `IN (…)` list under a statement's cap.
 */

/**
 * `values` cut, in order, into runs of `size`, the last holding what remains; none for nothing.
 * Every run is a copy. A `RangeError` for a size that is not a whole number of at least 1.
 */
export const chunksOf = <T>(values: ReadonlyArray<T>, size: number): T[][] => {
  if (!Number.isSafeInteger(size) || size < 1) {
    throw new RangeError(`A chunk holds a whole number of at least 1, not ${String(size)}`)
  }
  const chunks: T[][] = []
  for (let start = 0; start < values.length; start += size) {
    chunks.push(values.slice(start, start + size))
  }
  return chunks
}
