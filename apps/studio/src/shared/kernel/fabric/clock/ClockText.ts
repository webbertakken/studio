/**
 * Clock time as every surface prints it: `m:ss`, `h:mm:ss`, and the tenths a game clock shows when
 * time runs low. The rounding is the reading's meaning, so each reading names it: a stopwatch
 * floors (a second counts once it has passed), a countdown rounds up (`0:01` until it ends).
 */
import { SECOND_MS } from './TimeUnits'
import { WholeSeconds } from './WholeSeconds'

const MINUTE_SECONDS = 60
const HOUR_SECONDS = 60 * MINUTE_SECONDS
const TENTH_MS = SECOND_MS / 10

/** A number of at most two digits, zero-padded to two: `7` reads `07`, `42` stays `42`. */
export const twoDigits = (value: number): string => String(value).padStart(2, '0')

/** Whole seconds as `m:ss`; the minutes run on past an hour (`75:00`). */
const minutesAndSeconds = (wholeSeconds: number): string =>
  `${Math.floor(wholeSeconds / MINUTE_SECONDS)}:${twoDigits(wholeSeconds % MINUTE_SECONDS)}`

/** Whole seconds as `m:ss` under an hour, `h:mm:ss` from an hour. */
const hoursMinutesAndSeconds = (wholeSeconds: number): string => {
  const hours = Math.floor(wholeSeconds / HOUR_SECONDS)
  if (hours === 0) return minutesAndSeconds(wholeSeconds)
  return `${hours}:${twoDigits(Math.floor((wholeSeconds % HOUR_SECONDS) / MINUTE_SECONDS))}:${twoDigits(wholeSeconds % MINUTE_SECONDS)}`
}

/** A stopwatch: the milliseconds elapsed, floored to whole seconds; a negative span reads `0:00`. */
const elapsed = (ms: number): string => hoursMinutesAndSeconds(WholeSeconds.elapsed(ms))

/** A countdown: the milliseconds left as `m:ss`, rounded up so it reads `0:01` until it ends. */
const countdown = (ms: number): string => minutesAndSeconds(WholeSeconds.left(ms))

/** A game clock: `m:ss`, floored, with the tenths (`0:09.4`) once fewer than `tenthsBelowMs` are left. */
const withTenths = (ms: number, tenthsBelowMs: number): string => {
  const safe = Math.max(0, ms)
  const clock = minutesAndSeconds(Math.floor(safe / SECOND_MS))
  return safe < tenthsBelowMs ? `${clock}.${Math.floor((safe % SECOND_MS) / TENTH_MS)}` : clock
}

/** FP-namespace bundle for reading clock time as text. */
export const ClockText = {
  minutesAndSeconds,
  elapsed,
  countdown,
  withTenths,
} as const
