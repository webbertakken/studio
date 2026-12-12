/** How many decimal places a rounding keeps; `10 ** places` is exact for each. */
type DecimalPlaces = 1 | 2 | 3 | 4 | 5 | 6

/**
 * `value` rounded half up to `places` decimals, exactly as `Math.round(value * 10 ** places) /
 * 10 ** places`: binary floats keep their quirks (`1.005` rounds to `1`), and a small negative
 * rounds to `-0`. For a number to compare, store or draw; text for people goes through a locale.
 */
export const roundToPlaces = (value: number, places: DecimalPlaces): number => {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}
