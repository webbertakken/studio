import { chunksOf } from '../../domain/patterns/chunks'

/** D1 refuses a statement that binds more parameters than this (Cloudflare's D1 limits). */
export const D1_MAX_BOUND_PARAMETERS = 100

/** Values one `IN (…)` list binds: ten under the cap, for the statement's other parameters. */
export const D1_IN_LIST_MAX = 90

/**
 * The most rows one multi-row INSERT carries when each binds `parametersPerRow`; a `RangeError`
 * for a count that is not a whole number from 1 to the cap.
 */
const rowsPerInsert = (parametersPerRow: number): number => {
  if (
    !Number.isSafeInteger(parametersPerRow) ||
    parametersPerRow < 1 ||
    parametersPerRow > D1_MAX_BOUND_PARAMETERS
  ) {
    throw new RangeError(
      `A D1 row binds 1 to ${String(D1_MAX_BOUND_PARAMETERS)} parameters, not ${String(parametersPerRow)}`,
    )
  }
  return Math.floor(D1_MAX_BOUND_PARAMETERS / parametersPerRow)
}

/**
 * How a D1 statement stays under the bound-parameter cap
 * (docs/specs/003-system-architecture/monorepo.md): a long `IN (…)` list is read in lists of
 * {@link D1_IN_LIST_MAX}, and a multi-row insert carries as many rows as the cap holds.
 */
export const D1Statement = {
  rowsPerInsert,

  /** `values` in the `IN (…)` lists one statement each binds, in order; none for nothing. */
  inLists: <T>(values: ReadonlyArray<T>): T[][] => chunksOf(values, D1_IN_LIST_MAX),

  /** `rows` in the batches one multi-row INSERT each carries, `parametersPerRow` bound a row. */
  insertBatches: <T>(rows: ReadonlyArray<T>, parametersPerRow: number): T[][] =>
    chunksOf(rows, rowsPerInsert(parametersPerRow)),
} as const
