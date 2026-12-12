/**
 * The milliseconds in each unit of clock time, the one spelling of a span in milliseconds:
 * `7 * DAY_MS` reads as a week of timestamps, where seven times twenty-four hours of sixty minutes
 * of sixty seconds must be counted. A day is a fixed 24 hours of UTC, which is what every
 * epoch-millisecond sum means by it.
 */
export const SECOND_MS = 1000
export const MINUTE_MS = 60 * SECOND_MS
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS
export const WEEK_MS = 7 * DAY_MS
