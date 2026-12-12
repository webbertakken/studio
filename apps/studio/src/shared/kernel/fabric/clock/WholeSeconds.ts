/**
 * Milliseconds read as whole seconds. The rounding is the reading's meaning, so each reading names
 * it: a countdown rounds up (`1` until it ends), a stopwatch rounds down (a second counts once it
 * has passed), and a Unix timestamp is the second an instant falls in.
 */
import { SECOND_MS } from './TimeUnits'

/** The whole seconds a countdown shows for `ms` left: rounded up, and `0` once the time is up. */
const left = (ms: number): number => Math.ceil(Math.max(0, ms) / SECOND_MS)

/** The whole seconds a stopwatch shows for `ms` elapsed: rounded down, and `0` before it starts. */
const elapsed = (ms: number): number => Math.floor(Math.max(0, ms) / SECOND_MS)

/** The Unix timestamp (whole seconds since the epoch) of an epoch millisecond. */
const unix = (epochMs: number): number => Math.floor(epochMs / SECOND_MS)

/** FP-namespace bundle for reading milliseconds as whole seconds. */
export const WholeSeconds = {
  left,
  elapsed,
  unix,
} as const
