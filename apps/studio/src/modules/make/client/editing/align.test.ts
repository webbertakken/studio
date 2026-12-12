import { describe, expect, it } from 'vitest'
import { clamp } from '../../../../shared/kernel'
import {
  alignRgbaToReference,
  alignToReference,
  phaseCorrelation,
  shiftRgb,
  type RgbImage,
} from './align'

const createRgb = (width: number, height: number, fill: readonly number[]): RgbImage => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * 3 }, (_, index) => fill[index % 3] ?? 0),
})

/** Deterministic grain (LCG), the texture phase correlation locks onto. */
const noiseTexture = (
  width: number,
  height: number,
  seed: number,
  base: number,
  amplitude: number,
): RgbImage => {
  let state = seed
  const data = new Uint8Array(width * height * 3)
  for (let pixel = 0; pixel < width * height; pixel++) {
    state = (state * 1664525 + 1013904223) >>> 0
    const value = Math.round(base + ((state / 4294967296) * 2 - 1) * amplitude)
    data.fill(clamp(value, 0, 255), pixel * 3, pixel * 3 + 3)
  }
  return { width, height, data }
}

const cropRgb = (
  image: RgbImage,
  box: { x: number; y: number; width: number; height: number },
): RgbImage => {
  const data = new Uint8Array(box.width * box.height * 3)
  for (let row = 0; row < box.height; row++) {
    const from = ((box.y + row) * image.width + box.x) * 3
    data.set(image.data.subarray(from, from + box.width * 3), row * box.width * 3)
  }
  return { width: box.width, height: box.height, data }
}

const base = noiseTexture(160, 160, 31, 128, 20)

describe('phaseCorrelation', () => {
  it('finds zero shift between identical images', () => {
    const shift = phaseCorrelation(base, base)
    expect(shift.dx).toBeCloseTo(0, 1)
    expect(shift.dy).toBeCloseTo(0, 1)
  })

  it('recovers an integer translation', () => {
    const big = noiseTexture(160, 160, 41, 128, 30)
    const a = cropRgb(big, { x: 16, y: 16, width: 128, height: 128 })
    const b = cropRgb(big, { x: 13, y: 18, width: 128, height: 128 })
    const shift = phaseCorrelation(a, b)
    // b's content sits 3 px right and 2 px up relative to a.
    expect(shift.dx).toBeCloseTo(3, 0)
    expect(shift.dy).toBeCloseTo(-2, 0)
    expect(shift.peak).toBeGreaterThan(0.3)
  })
})

describe('shiftRgb', () => {
  it('translates by whole pixels with edge replication', () => {
    const image = createRgb(4, 1, [0, 0, 0])
    image.data[3] = 100
    const shifted = shiftRgb(image, 1, 0)
    expect(shifted.data[6]).toBe(100)
    expect(shifted.data[3]).toBe(0)
  })

  it('undoes a measured translation (round trip back to the reference)', () => {
    const big = noiseTexture(160, 160, 42, 128, 30)
    const a = cropRgb(big, { x: 16, y: 16, width: 128, height: 128 })
    const b = cropRgb(big, { x: 13, y: 18, width: 128, height: 128 })
    const { dx, dy } = phaseCorrelation(a, b)
    const aligned = shiftRgb(b, -dx, -dy)
    let difference = 0
    for (let y = 8; y < 120; y++) {
      for (let x = 8; x < 120; x++) {
        difference += Math.abs(
          (aligned.data[(y * 128 + x) * 3] ?? 0) - (a.data[(y * 128 + x) * 3] ?? 0),
        )
      }
    }
    expect(difference / (112 * 112)).toBeLessThan(1)
  })
})

describe('alignToReference', () => {
  const big = noiseTexture(160, 160, 43, 128, 30)
  const reference = cropRgb(big, { x: 16, y: 16, width: 128, height: 128 })

  it('shifts a drifted edit back onto the reference and reports the correction', () => {
    const drifted = cropRgb(big, { x: 14, y: 17, width: 128, height: 128 })
    const { image, applied } = alignToReference(reference, drifted)
    expect(applied?.dx).toBeCloseTo(2, 0)
    expect(applied?.dy).toBeCloseTo(-1, 0)
    let difference = 0
    for (let y = 8; y < 120; y++) {
      for (let x = 8; x < 120; x++) {
        difference += Math.abs(
          (image.data[(y * 128 + x) * 3] ?? 0) - (reference.data[(y * 128 + x) * 3] ?? 0),
        )
      }
    }
    expect(difference / (112 * 112)).toBeLessThan(1)
  })

  it('leaves a sub-threshold drift alone', () => {
    const { image, applied } = alignToReference(reference, reference)
    expect(applied).toBeNull()
    expect(image).toBe(reference)
  })

  it('refuses a correction larger than it may trust (a reframed output)', () => {
    const reframed = cropRgb(big, { x: 0, y: 0, width: 128, height: 128 })
    expect(alignToReference(reference, reframed, { maxShiftPx: 8 }).applied).toBeNull()
  })
})

describe('alignRgbaToReference', () => {
  const toRgba = (image: RgbImage) =>
    Uint8ClampedArray.from({ length: image.width * image.height * 4 }, (_, index) =>
      index % 4 === 3 ? 255 : (image.data[Math.floor(index / 4) * 3 + (index % 4)] ?? 0),
    )
  const big = noiseTexture(160, 160, 44, 128, 30)
  const reference = cropRgb(big, { x: 16, y: 16, width: 128, height: 128 })

  it('shifts a drifted RGBA patch back and reports it', () => {
    const drifted = cropRgb(big, { x: 13, y: 16, width: 128, height: 128 })
    const result = alignRgbaToReference(toRgba(reference), toRgba(drifted), 128, 128)
    expect(result?.applied.dx).toBeCloseTo(3, 0)
    expect(result?.data[3]).toBe(255)
  })

  it('is null for an undrifted patch (LaMa)', () => {
    expect(alignRgbaToReference(toRgba(reference), toRgba(reference), 128, 128)).toBeNull()
  })
})
