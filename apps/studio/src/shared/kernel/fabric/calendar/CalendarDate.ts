/**
 * A calendar day, `YYYY-MM-DD`, as players read it: "4 October 2026". Used wherever a dated record
 * (What's new, news) shows its date; the day never shifts with the reader's time zone.
 */
import { twoDigits } from '../clock/ClockText'
import { DAY_MS } from '../clock/TimeUnits'
import type { Locale } from '../text/Locale'

/** Midnight UTC that opens `date`, as a `Date`. */
const midnightOf = (date: string): Date => new Date(`${date}T00:00:00.000Z`)

const longFormats = new Map<Locale, Intl.DateTimeFormat>()

/** Created on first use per locale, so importing this module costs nothing and it tree-shakes away unused. */
const format = (locale: Locale): Intl.DateTimeFormat => {
  let formatter = longFormats.get(locale)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    longFormats.set(locale, formatter)
  }
  return formatter
}

const monthFormats = new Map<Locale, Intl.DateTimeFormat>()

const formatMonthOf = (locale: Locale): Intl.DateTimeFormat => {
  let formatter = monthFormats.get(locale)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    monthFormats.set(locale, formatter)
  }
  return formatter
}

const dayFormats = new Map<Locale, Intl.DateTimeFormat>()

const formatDayOf = (locale: Locale): Intl.DateTimeFormat => {
  let formatter = dayFormats.get(locale)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    dayFormats.set(locale, formatter)
  }
  return formatter
}

/**
 * Gregorian digits in a fixed locale: the day is read from the formatter's parts, never from a
 * locale's pattern, so no locale's order or numerals reach the key.
 */
const ZONED_DAY_LOCALE = 'en-US-u-ca-gregory-nu-latn'

const zonedDayFormats = new Map<string, Intl.DateTimeFormat>()

const zonedDayFormatOf = (timeZone: string): Intl.DateTimeFormat => {
  let formatter = zonedDayFormats.get(timeZone)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(ZONED_DAY_LOCALE, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    })
    zonedDayFormats.set(timeZone, formatter)
  }
  return formatter
}

/** `YYYY-MM-DD` of the moment in the runtime's own zone, from the `Date`'s local fields. */
const ownZoneDayOf = (at: number): string => {
  const moment = new Date(at)
  return `${String(moment.getFullYear())}-${twoDigits(moment.getMonth() + 1)}-${twoDigits(moment.getDate())}`
}

const namedZoneDayOf = (at: number, timeZone: string): string => {
  const parts = zonedDayFormatOf(timeZone).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

/**
 * Three-letter English months, a fixed table rather than `Intl`: runtimes disagree on September
 * ("Sep" or "Sept"), and a shared result must read the same from the browser and the Worker.
 */
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

export const CalendarDate = {
  /** "4 October 2026" for `2026-10-04`; "4 oktober 2026" in Dutch. */
  format: (date: string, locale: Locale): string => format(locale).format(midnightOf(date)),
  /** "4 Oct 2026" for `2026-10-04`: a shared daily result's date (dailies-and-streaks). */
  formatShort: (date: string): string => {
    const day = midnightOf(date)
    return `${String(day.getUTCDate())} ${SHORT_MONTHS[day.getUTCMonth()] ?? ''} ${String(day.getUTCFullYear())}`
  },
  /** "March 2026" for any day of `2026-03`. */
  formatMonth: (date: string, locale: Locale): string =>
    formatMonthOf(locale).format(midnightOf(date)),
  /**
   * "Friday 9 October", or "Friday 9 October 2026" with the year: a day heading; "vrijdag 9 oktober" in Dutch.
   * Composed from its parts, so no locale's comma slips in.
   */
  formatDay: (
    date: string,
    { withYear }: { readonly withYear: boolean },
    locale: Locale,
  ): string => {
    const parts = formatDayOf(locale).formatToParts(midnightOf(date))
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((entry) => entry.type === type)?.value ?? ''
    const day = `${part('weekday')} ${part('day')} ${part('month')}`
    return withYear ? `${day} ${part('year')}` : day
  },
  /**
   * '6 November', or '31 December 2025' with the year: a day named without its weekday, as a late daily names its
   * day; '6 november' in Dutch. Composed from its parts, as `formatDay` is.
   */
  formatDayMonth: (
    date: string,
    { withYear }: { readonly withYear: boolean },
    locale: Locale,
  ): string => {
    const parts = format(locale).formatToParts(midnightOf(date))
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((entry) => entry.type === type)?.value ?? ''
    const day = `${part('day')} ${part('month')}`
    return withYear ? `${day} ${part('year')}` : day
  },
  /** The UTC calendar day of an epoch-ms moment, `YYYY-MM-DD`. */
  fromEpochMs: (at: number): string => new Date(at).toISOString().slice(0, 10),
  /**
   * The calendar day an epoch-ms moment falls on where it is read, `YYYY-MM-DD`: in `timeZone`, an
   * IANA name such as `Europe/Amsterdam`, else in the runtime's own zone (the device's, the
   * author's). Throws a RangeError for a zone that is not an IANA name.
   */
  zonedFromEpochMs: (at: number, timeZone?: string): string =>
    timeZone === undefined ? ownZoneDayOf(at) : namedZoneDayOf(at, timeZone),
  /**
   * The epoch ms of midnight UTC that opens `date`, the inverse of `fromEpochMs`; NaN for unreadable
   * text. `2026-02-30` reads as 2 March: check outside input with `isDay` first.
   */
  toEpochMs: (date: string): number => midnightOf(date).getTime(),
  /**
   * The epoch ms of midnight UTC that opens the UTC day `at` falls on: `toEpochMs(fromEpochMs(at))`
   * without the text. Every "today from midnight" window and "time left today" reading starts here.
   */
  dayStartAt: (at: number): number => Math.floor(at / DAY_MS) * DAY_MS,
  /** Whether `text` is a `YYYY-MM-DD` that names a real day: `2028-02-29`, never `2026-02-30`. */
  isDay: (text: string): boolean => {
    const at = CalendarDate.toEpochMs(text)
    return Number.isFinite(at) && CalendarDate.fromEpochMs(at) === text
  },
  /** The UTC weekday of `date`, Sunday 0 to Saturday 6, as `Date.getUTCDay` counts. */
  weekday: (date: string): number => midnightOf(date).getUTCDay(),
  /** Whole days from `earlier` to `later`; negative when `later` comes first. */
  daysBetween: (earlier: string, later: string): number =>
    (CalendarDate.toEpochMs(later) - CalendarDate.toEpochMs(earlier)) / DAY_MS,
  /** The calendar day `days` after `date` (before it when negative): `2027-01-01` for `2026-12-31` and 1. */
  addDays: (date: string, days: number): string =>
    CalendarDate.fromEpochMs(CalendarDate.toEpochMs(date) + days * DAY_MS),
} as const
