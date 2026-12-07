// OKLCH from and to sRGB (Björn Ottosson's matrices, as CSS Color 4 uses them), and the WCAG 2.2
// contrast ratio. The room is computed in OKLCH; contrast is judged on what the screen paints.

export type Srgb = { readonly red: number; readonly green: number; readonly blue: number }

export type Oklch = { readonly lightness: number; readonly chroma: number; readonly hue: number }

const toLinear = (channel: number): number => {
  const scaled = channel / 255
  return scaled <= 0.040_45 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

const toGamma = (linear: number): number => {
  const clipped = Math.min(1, Math.max(0, linear))
  const encoded = clipped <= 0.003_130_8 ? clipped * 12.92 : 1.055 * clipped ** (1 / 2.4) - 0.055
  return encoded * 255
}

export const srgbToOklch = ({ red, green, blue }: Srgb): Oklch => {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const l = Math.cbrt(0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b)
  const m = Math.cbrt(0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b)
  const s = Math.cbrt(0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b)
  const lightness = 0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s
  const aAxis = 1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s
  const bAxis = 0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s
  const hue = ((Math.atan2(bAxis, aAxis) * 180) / Math.PI + 360) % 360
  return { lightness, chroma: Math.hypot(aAxis, bAxis), hue }
}

/** The sRGB colour a browser paints for an OKLCH colour, each channel clipped to the gamut. */
export const oklchToSrgb = ({ lightness, chroma, hue }: Oklch): Srgb => {
  const radians = (hue * Math.PI) / 180
  const aAxis = chroma * Math.cos(radians)
  const bAxis = chroma * Math.sin(radians)
  const l = (lightness + 0.396_337_777_4 * aAxis + 0.215_803_757_3 * bAxis) ** 3
  const m = (lightness - 0.105_561_345_8 * aAxis - 0.063_854_172_8 * bAxis) ** 3
  const s = (lightness - 0.089_484_177_5 * aAxis - 1.291_485_548 * bAxis) ** 3
  return {
    red: toGamma(4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s),
    green: toGamma(-1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s),
    blue: toGamma(-0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s),
  }
}

const relativeLuminance = ({ red, green, blue }: Srgb): number =>
  0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue)

/** WCAG 2.2 contrast ratio, from 1 to 21. */
export const contrastRatio = (first: Srgb, second: Srgb): number => {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second))
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second))
  return (lighter + 0.05) / (darker + 0.05)
}
