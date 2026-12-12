import { Locale } from './Locale'
import { PluralCategory } from './PluralCategory'

const formats = new Map<Locale, Intl.NumberFormat>()
const roundedFormats = new Map<string, Intl.NumberFormat>()
const percentFormats = new Map<string, Intl.NumberFormat>()
const fixedFormats = new Map<string, Intl.NumberFormat>()

/** How a number is rounded for reading: at most this many fraction digits, in its locale. */
type RoundedOptions = {
  readonly fractionDigits: number
  readonly locale: Locale
}

/** How a number is written with exactly this many fraction digits, its whole part padded to `integerDigits`. */
type FixedOptions = {
  readonly fractionDigits: number
  readonly integerDigits?: number
  readonly locale: Locale
}

/** How a share is written as a percent: its fraction digits (0 by default) and its locale. */
type PercentOptions = {
  readonly fractionDigits?: number
  readonly locale: Locale
}

const ENGLISH_ORDINAL_SUFFIX: Readonly<Record<Intl.LDMLPluralRule, string>> = {
  zero: 'th',
  one: 'st',
  two: 'nd',
  few: 'rd',
  many: 'th',
  other: 'th',
}

/**
 * A number as a locale writes it (docs/specs/027-language/locale.md, Numbers, dates and lists): "1,234" in British
 * English, "1.234" in Dutch. One `Intl.NumberFormat` per locale, made on first use.
 */
export const NumberText = {
  format: (value: number, locale: Locale): string => {
    let format = formats.get(locale)
    if (format === undefined) {
      format = new Intl.NumberFormat(locale)
      formats.set(locale, format)
    }
    return format.format(value)
  },
  /**
   * A number rounded to at most that many fraction digits, trailing zeros dropped: 2.345 is "2.35" with two,
   * 2.5 is "2.5" and 2 is "2" with one, "2,35" in Dutch. One `Intl.NumberFormat` per locale and digit count,
   * made on first use.
   */
  rounded: (value: number, { fractionDigits, locale }: RoundedOptions): string => {
    const key = `${locale}|${fractionDigits}`
    let format = roundedFormats.get(key)
    if (format === undefined) {
      format = new Intl.NumberFormat(locale, { maximumFractionDigits: fractionDigits })
      roundedFormats.set(key, format)
    }
    return format.format(value)
  },
  /**
   * A number with exactly that many fraction digits, zeros kept: 61 is "61.00" with two, "61,00" in Dutch; a
   * clock's seconds pad their whole part (`integerDigits: 2`, "01.23"). Never `toFixed`, which writes no locale's
   * decimal sign (#5378). One `Intl.NumberFormat` per locale and digit counts, made on first use.
   */
  fixed: (value: number, { fractionDigits, integerDigits = 1, locale }: FixedOptions): string => {
    const key = `${locale}|${fractionDigits}|${integerDigits}`
    let format = fixedFormats.get(key)
    if (format === undefined) {
      format = new Intl.NumberFormat(locale, {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
        minimumIntegerDigits: integerDigits,
      })
      fixedFormats.set(key, format)
    }
    return format.format(value)
  },
  /**
   * A share (0.125) as a percent ("13%", "12.5%" with one fraction digit, "12,5%" in Dutch), exactly that many
   * fraction digits. One `Intl.NumberFormat` per locale and digit count, made on first use.
   */
  percent: (share: number, { fractionDigits = 0, locale }: PercentOptions): string => {
    const key = `${locale}|${fractionDigits}`
    let format = percentFormats.get(key)
    if (format === undefined) {
      format = new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      })
      percentFormats.set(key, format)
    }
    return format.format(share)
  },
  /**
   * A place in English copy: "1st", "2nd", "3rd", "4th", "11th", "21st". A catalogue line that is translated
   * writes its ordinal as a `selectordinal` in the template instead.
   */
  ordinal: (value: number): string =>
    `${value}${ENGLISH_ORDINAL_SUFFIX[PluralCategory.ordinal(value, Locale.source)]}`,
} as const
