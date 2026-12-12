import { describe, expect, it } from 'vitest'
import { medianColourOffset } from './composite'

/** Build an RGBA buffer of `count` pixels from a per-pixel colour function. */
function rgba(
  count: number,
  colour: (index: number) => [number, number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(count * 4)
  for (let i = 0; i < count; i++) {
    const [r, g, b, a] = colour(i)
    data[i * 4] = r
    data[i * 4 + 1] = g
    data[i * 4 + 2] = b
    data[i * 4 + 3] = a
  }
  return data
}

describe('medianColourOffset', () => {
  // `excluded` alpha >= 128 marks the shape and its surroundings (the object, its shadow, its glow).
  it('returns the per-channel median original-minus-patch delta over the non-excluded pixels', () => {
    const original = rgba(5, () => [110, 120, 130, 255])
    const patch = rgba(5, (i) => (i === 4 ? [0, 0, 0, 255] : [100, 118, 134, 255]))
    const excluded = rgba(5, () => [0, 0, 0, 0])
    // Four pixels say +10, +2, -4; one outlier says +110: the median ignores it.
    expect(medianColourOffset(original, patch, excluded, 50)).toEqual({ r: 10, g: 2, b: -4 })
  })

  it('is not biased by the shadow the removed object cast around the shape', () => {
    // Original: a dark shadow ring (excluded) on a bright ground; patch: clean bright ground.
    const original = rgba(10, (i) => (i < 3 ? [60, 60, 60, 255] : [210, 210, 210, 255]))
    const patch = rgba(10, () => [210, 210, 210, 255])
    const excluded = rgba(10, (i) => [0, 0, 0, i < 3 ? 255 : 0])
    expect(medianColourOffset(original, patch, excluded, 50)).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('is zero for a LaMa patch, identical to the original outside its mask', () => {
    const original = rgba(6, (i) => [i * 20, 100, 200 - i * 10, 255])
    const patch = rgba(6, (i) => (i === 0 ? [255, 0, 0, 255] : [i * 20, 100, 200 - i * 10, 255]))
    const excluded = rgba(6, (i) => [0, 0, 0, i === 0 ? 255 : 0])
    expect(medianColourOffset(original, patch, excluded, 50)).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('clamps the offset magnitude to +/- maxShift', () => {
    const original = rgba(2, () => [255, 0, 0, 255])
    const patch = rgba(2, () => [0, 255, 0, 255])
    const excluded = rgba(2, () => [0, 0, 0, 0])
    expect(medianColourOffset(original, patch, excluded, 24)).toEqual({ r: 24, g: -24, b: 0 })
  })

  it('returns a zero offset when every pixel is excluded', () => {
    const original = rgba(2, () => [10, 20, 30, 255])
    const patch = rgba(2, () => [40, 50, 60, 255])
    const excluded = rgba(2, () => [0, 0, 0, 255])
    expect(medianColourOffset(original, patch, excluded, 24)).toEqual({ r: 0, g: 0, b: 0 })
  })
})
