/**
 * Whether an untrusted value is a whole number (an integer) from `min` to `max`, both inclusive: a
 * count from `0` up by default. A signed whole number passes `Number.NEGATIVE_INFINITY` as `min`;
 * `Number.isSafeInteger` is the bounds `Number.MIN_SAFE_INTEGER`..`Number.MAX_SAFE_INTEGER`.
 */
export const isWholeNumber = (
  value: unknown,
  min = 0,
  max = Number.POSITIVE_INFINITY,
): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const DECIMAL_DIGITS = /^\d+$/

/**
 * The whole number that untrusted text (a query value, a header, a path segment, a cursor part)
 * names in plain decimal digits, from `min` to `max`, both inclusive; `null` for absent text and for
 * anything else: signs, spaces, fractions, exponents, hex. A count from `0` by default, capped at
 * the safe integers so the number read is the number written.
 */
export const parseWholeNumber = (
  text: string | null | undefined,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number | null => {
  if (text === null || text === undefined || !DECIMAL_DIGITS.test(text)) return null
  const value = Number(text)
  return isWholeNumber(value, min, max) ? value : null
}
