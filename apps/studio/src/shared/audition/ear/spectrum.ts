/** Power spectra of short windows of a sound, by a radix-2 Fourier transform. */

const window = (size: number): Float32Array =>
  Float32Array.from(
    { length: size },
    (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / size),
  )

const reversed = (index: number, bits: number): number => {
  let left = index
  let result = 0
  for (let bit = 0; bit < bits; bit++) {
    result = (result << 1) | (left & 1)
    left >>= 1
  }
  return result
}

export type Spectra = {
  /** The power of each bin from 0 to half the rate, for the `size` samples that start at `at`. */
  readonly at: (samples: Float32Array, at: number) => Float32Array
}

/** `size` is a power of two. */
const of = (size: number): Spectra => {
  const bits = Math.round(Math.log2(size))
  const shape = window(size)
  const order = Uint32Array.from({ length: size }, (_, index) => reversed(index, bits))
  const cosines = Float32Array.from({ length: size / 2 }, (_, k) =>
    Math.cos((-2 * Math.PI * k) / size),
  )
  const sines = Float32Array.from({ length: size / 2 }, (_, k) =>
    Math.sin((-2 * Math.PI * k) / size),
  )
  const real = new Float32Array(size)
  const imaginary = new Float32Array(size)

  const transform = () => {
    for (let span = 2; span <= size; span *= 2) {
      const half = span / 2
      const step = size / span
      for (let start = 0; start < size; start += span) {
        for (let k = 0; k < half; k++) {
          const cosine = cosines[k * step] ?? 0
          const sine = sines[k * step] ?? 0
          const low = start + k
          const high = low + half
          const re = (real[high] ?? 0) * cosine - (imaginary[high] ?? 0) * sine
          const im = (real[high] ?? 0) * sine + (imaginary[high] ?? 0) * cosine
          real[high] = (real[low] ?? 0) - re
          imaginary[high] = (imaginary[low] ?? 0) - im
          real[low] = (real[low] ?? 0) + re
          imaginary[low] = (imaginary[low] ?? 0) + im
        }
      }
    }
  }

  return {
    at: (samples, at) => {
      for (let index = 0; index < size; index++) {
        const from = order[index] ?? 0
        real[index] = (samples[at + from] ?? 0) * (shape[from] ?? 0)
        imaginary[index] = 0
      }
      transform()
      return Float32Array.from(
        { length: size / 2 },
        (_, bin) => (real[bin] ?? 0) ** 2 + (imaginary[bin] ?? 0) ** 2,
      )
    },
  }
}

export const Spectra = { of } as const
