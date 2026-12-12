/**
 * Global alignment for mask-free editor output: instruction editors regenerate the whole frame and
 * can drift by a pixel or more, which would make the region-clipped composite shear against the
 * master. `phaseCorrelation` measures the translation (sub-pixel), `shiftRgb` undoes it; the
 * compositor aligns every patch through `alignRgbaToReference` before clipping it to its region.
 */

import { clamp } from '../../../../shared/kernel'

/** Interleaved 8-bit RGB (the FTD lab's raster shape). */
export type RgbImage = {
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
}

const lumaPlane = (image: RgbImage): Float32Array =>
  Float32Array.from(
    { length: image.width * image.height },
    (_, pixel) =>
      0.299 * (image.data[pixel * 3] ?? 0) +
      0.587 * (image.data[pixel * 3 + 1] ?? 0) +
      0.114 * (image.data[pixel * 3 + 2] ?? 0),
  )

/** Largest analysis window (px, power of two). */
const MAX_WINDOW = 512

/** Reorders a line into bit-reversed index order, in place: the FFT's first step. */
const bitReversePermute = (real: Float64Array, imaginary: Float64Array): void => {
  const length = real.length
  for (let index = 1, reversed = 0; index < length; index++) {
    let bit = length >> 1
    for (; reversed & bit; bit >>= 1) reversed ^= bit
    reversed ^= bit
    if (index < reversed) {
      const swapReal = real[index] ?? 0
      real[index] = real[reversed] ?? 0
      real[reversed] = swapReal
      const swapImaginary = imaginary[index] ?? 0
      imaginary[index] = imaginary[reversed] ?? 0
      imaginary[reversed] = swapImaginary
    }
  }
}

/** The FFT's butterfly passes over a bit-reversed line, in place. */
const butterflyPasses = (real: Float64Array, imaginary: Float64Array, inverse: boolean): void => {
  const length = real.length
  for (let size = 2; size <= length; size <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / size
    const stepReal = Math.cos(angle)
    const stepImaginary = Math.sin(angle)
    for (let start = 0; start < length; start += size) {
      let twiddleReal = 1
      let twiddleImaginary = 0
      for (let offset = 0; offset < size / 2; offset++) {
        const even = start + offset
        const odd = even + size / 2
        const oddReal = (real[odd] ?? 0) * twiddleReal - (imaginary[odd] ?? 0) * twiddleImaginary
        const oddImaginary =
          (real[odd] ?? 0) * twiddleImaginary + (imaginary[odd] ?? 0) * twiddleReal
        real[odd] = (real[even] ?? 0) - oddReal
        imaginary[odd] = (imaginary[even] ?? 0) - oddImaginary
        real[even] = (real[even] ?? 0) + oddReal
        imaginary[even] = (imaginary[even] ?? 0) + oddImaginary
        const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary
        twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal
        twiddleReal = nextReal
      }
    }
  }
}

/** In-place iterative radix-2 FFT over one line (length must be a power of two). */
const fft = (real: Float64Array, imaginary: Float64Array, inverse: boolean): void => {
  bitReversePermute(real, imaginary)
  butterflyPasses(real, imaginary, inverse)
  if (!inverse) return
  const length = real.length
  for (let index = 0; index < length; index++) {
    real[index] = (real[index] ?? 0) / length
    imaginary[index] = (imaginary[index] ?? 0) / length
  }
}

const fft2d = (real: Float64Array, imaginary: Float64Array, size: number, inverse: boolean) => {
  const lineReal = new Float64Array(size)
  const lineImaginary = new Float64Array(size)
  for (let pass = 0; pass < 2; pass++) {
    for (let line = 0; line < size; line++) {
      for (let index = 0; index < size; index++) {
        const at = pass === 0 ? line * size + index : index * size + line
        lineReal[index] = real[at] ?? 0
        lineImaginary[index] = imaginary[at] ?? 0
      }
      fft(lineReal, lineImaginary, inverse)
      for (let index = 0; index < size; index++) {
        const at = pass === 0 ? line * size + index : index * size + line
        real[at] = lineReal[index] ?? 0
        imaginary[at] = lineImaginary[index] ?? 0
      }
    }
  }
}

const windowedLuma = (image: RgbImage, size: number): Float64Array => {
  const luma = lumaPlane(image)
  const offsetX = Math.floor((image.width - size) / 2)
  const offsetY = Math.floor((image.height - size) / 2)
  const out = new Float64Array(size * size)
  let sum = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = luma[(y + offsetY) * image.width + x + offsetX] ?? 0
      out[y * size + x] = value
      sum += value
    }
  }
  const average = sum / out.length
  for (let y = 0; y < size; y++) {
    const windowY = 0.5 - 0.5 * Math.cos((2 * Math.PI * y) / (size - 1))
    for (let x = 0; x < size; x++) {
      const windowX = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / (size - 1))
      out[y * size + x] = ((out[y * size + x] ?? 0) - average) * windowX * windowY
    }
  }
  return out
}

export type Translation = {
  /** Horizontal displacement of `moving` relative to `reference` (px, + = right). */
  readonly dx: number
  /** Vertical displacement (px, + = down). */
  readonly dy: number
  /** Normalised correlation peak (0-1): low means the images barely match. */
  readonly peak: number
}

/** The parabolic sub-pixel offset of a peak from its two neighbours. */
const refine = (minus: number, centre: number, plus: number) => {
  const denominator = minus - 2 * centre + plus
  return denominator === 0 ? 0 : (0.5 * (minus - plus)) / denominator
}

/**
 * Phase correlation over the largest centred power-of-two square (max 512) of both images, Hann
 * windowed, with parabolic sub-pixel refinement of the peak.
 */
export const phaseCorrelation = (reference: RgbImage, moving: RgbImage): Translation => {
  let size = 1
  while (size * 2 <= Math.min(reference.width, reference.height, MAX_WINDOW)) size *= 2
  const referenceReal = windowedLuma(reference, size)
  const movingReal = windowedLuma(moving, size)
  const referenceImaginary = new Float64Array(size * size)
  const movingImaginary = new Float64Array(size * size)
  fft2d(referenceReal, referenceImaginary, size, false)
  fft2d(movingReal, movingImaginary, size, false)
  const real = new Float64Array(size * size)
  const imaginary = new Float64Array(size * size)
  for (let index = 0; index < real.length; index++) {
    // conj(reference) * moving, normalised to unit magnitude.
    const ar = referenceReal[index] ?? 0
    const ai = -(referenceImaginary[index] ?? 0)
    const br = movingReal[index] ?? 0
    const bi = movingImaginary[index] ?? 0
    const productReal = ar * br - ai * bi
    const productImaginary = ar * bi + ai * br
    const magnitude = Math.hypot(productReal, productImaginary) || 1
    real[index] = productReal / magnitude
    imaginary[index] = productImaginary / magnitude
  }
  fft2d(real, imaginary, size, true)
  let best = 0
  for (let index = 1; index < real.length; index++) {
    if ((real[index] ?? 0) > (real[best] ?? 0)) best = index
  }
  const peakX = best % size
  const peakY = (best - peakX) / size
  const value = (x: number, y: number) =>
    real[((y + size) % size) * size + ((x + size) % size)] ?? 0
  const subX = refine(value(peakX - 1, peakY), value(peakX, peakY), value(peakX + 1, peakY))
  const subY = refine(value(peakX, peakY - 1), value(peakX, peakY), value(peakX, peakY + 1))
  const wrap = (coordinate: number) => (coordinate > size / 2 ? coordinate - size : coordinate)
  return { dx: wrap(peakX) + subX, dy: wrap(peakY) + subY, peak: real[best] ?? 0 }
}

/** Translate by (dx, dy) with bilinear sampling and edge replication: out(x, y) = in(x-dx, y-dy). */
export const shiftRgb = (image: RgbImage, dx: number, dy: number): RgbImage => {
  const { width, height } = image
  const data = new Uint8Array(image.data.length)
  const sample = (x: number, y: number, channel: number) => {
    const clampedX = clamp(x, 0, width - 1)
    const clampedY = clamp(y, 0, height - 1)
    return image.data[(clampedY * width + clampedX) * 3 + channel] ?? 0
  }
  for (let y = 0; y < height; y++) {
    const sourceY = y - dy
    const y0 = Math.floor(sourceY)
    const fractionY = sourceY - y0
    for (let x = 0; x < width; x++) {
      const sourceX = x - dx
      const x0 = Math.floor(sourceX)
      const fractionX = sourceX - x0
      for (let channel = 0; channel < 3; channel++) {
        const top =
          sample(x0, y0, channel) * (1 - fractionX) + sample(x0 + 1, y0, channel) * fractionX
        const bottom =
          sample(x0, y0 + 1, channel) * (1 - fractionX) +
          sample(x0 + 1, y0 + 1, channel) * fractionX
        data[(y * width + x) * 3 + channel] = Math.round(top * (1 - fractionY) + bottom * fractionY)
      }
    }
  }
  return { width, height, data }
}

/**
 * Smallest drift worth correcting (px): below it, resampling blurs more than it fixes. Provenance:
 * FTD lab 5.6 (drift above 1 px on 7 % of Qwen-Image-2.1 fills; aligned fills scored as before).
 */
export const ALIGN_MIN_SHIFT_PX = 1
/** Largest drift trusted as a translation (px); beyond it the edit reframed or rescaled. */
const ALIGN_MAX_SHIFT_PX = 16
/** Correlation peak below which the measured shift is noise. */
const ALIGN_MIN_PEAK = 0.1

/**
 * Undo a mask-free editor's global drift (5.6): measure `moving` against `reference` and shift it
 * back when the drift is large enough to matter and small and clear enough to trust.
 */
export const alignToReference = (
  reference: RgbImage,
  moving: RgbImage,
  options: {
    readonly minShiftPx?: number
    readonly maxShiftPx?: number
    readonly minPeak?: number
  } = {},
): { readonly image: RgbImage; readonly applied: Translation | null } => {
  const drift = phaseCorrelation(reference, moving)
  const magnitude = Math.hypot(drift.dx, drift.dy)
  const trusted =
    magnitude >= (options.minShiftPx ?? ALIGN_MIN_SHIFT_PX) &&
    magnitude <= (options.maxShiftPx ?? ALIGN_MAX_SHIFT_PX) &&
    drift.peak >= (options.minPeak ?? ALIGN_MIN_PEAK)
  return trusted
    ? { image: shiftRgb(moving, -drift.dx, -drift.dy), applied: drift }
    : { image: moving, applied: null }
}

const rgbaToRgb = (rgba: Uint8ClampedArray, width: number, height: number): RgbImage => {
  const data = new Uint8Array(width * height * 3)
  for (let pixel = 0; pixel < width * height; pixel++) {
    data[pixel * 3] = rgba[pixel * 4] ?? 0
    data[pixel * 3 + 1] = rgba[pixel * 4 + 1] ?? 0
    data[pixel * 3 + 2] = rgba[pixel * 4 + 2] ?? 0
  }
  return { width, height, data }
}

/**
 * The compositor's entry: align an RGBA patch (a full-frame edit) onto the RGBA original. Returns
 * the shifted pixels (alpha opaque) and the correction, or `null` when no trusted drift was found.
 */
export const alignRgbaToReference = (
  original: Uint8ClampedArray,
  patch: Uint8ClampedArray,
  width: number,
  height: number,
): { readonly data: Uint8ClampedArray; readonly applied: Translation } | null => {
  const { image, applied } = alignToReference(
    rgbaToRgb(original, width, height),
    rgbaToRgb(patch, width, height),
  )
  if (!applied) return null
  const data = new Uint8ClampedArray(width * height * 4)
  for (let pixel = 0; pixel < width * height; pixel++) {
    data[pixel * 4] = image.data[pixel * 3] ?? 0
    data[pixel * 4 + 1] = image.data[pixel * 3 + 1] ?? 0
    data[pixel * 4 + 2] = image.data[pixel * 3 + 2] ?? 0
    data[pixel * 4 + 3] = 255
  }
  return { data, applied }
}
