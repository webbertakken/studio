import { describe, expect, it } from 'vitest'
import { contrastRatio, oklchToSrgb, srgbToOklch } from './oklch'

describe('srgbToOklch', () => {
  it('reads white as full lightness without chroma', () => {
    const white = srgbToOklch({ red: 255, green: 255, blue: 255 })
    expect(white.lightness).toBeCloseTo(1, 3)
    expect(white.chroma).toBeLessThan(0.001)
  })

  it('reads pure red at its CSS Color 4 reference values', () => {
    const red = srgbToOklch({ red: 255, green: 0, blue: 0 })
    expect(red.lightness).toBeCloseTo(0.628, 3)
    expect(red.chroma).toBeCloseTo(0.2577, 3)
    expect(red.hue).toBeCloseTo(29.23, 1)
  })
})

describe('oklchToSrgb', () => {
  it('round-trips an in-gamut colour', () => {
    const colour = oklchToSrgb({ lightness: 0.628, chroma: 0.2577, hue: 29.23 })
    expect(colour.red).toBeCloseTo(255, 0)
    expect(colour.green).toBeCloseTo(0, 0)
    expect(colour.blue).toBeCloseTo(0, 0)
  })

  it('clips an out-of-gamut colour per channel, as the browser paints it', () => {
    const colour = oklchToSrgb({ lightness: 0.9, chroma: 0.4, hue: 140 })
    for (const channel of [colour.red, colour.green, colour.blue]) {
      expect(channel).toBeGreaterThanOrEqual(0)
      expect(channel).toBeLessThanOrEqual(255)
    }
  })
})

describe('contrastRatio', () => {
  it('gives 21:1 for black on white (WCAG 2.2 definition)', () => {
    const black = { red: 0, green: 0, blue: 0 }
    const white = { red: 255, green: 255, blue: 255 }
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5)
  })

  it('is symmetric', () => {
    const grey = { red: 119, green: 119, blue: 119 }
    const white = { red: 255, green: 255, blue: 255 }
    expect(contrastRatio(grey, white)).toBe(contrastRatio(white, grey))
  })
})
