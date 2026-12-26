import { Decibels } from './decibels'
import type { Sound } from './sound'

/** How loud a sound is to an ear: K-weighted (ITU-R BS.1770), read over its loudest tenth of a second. */

/** A tenth of a second: short enough for a click, long enough for what an ear sums up. */
const WINDOW_SECONDS = 0.1

type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

/** The two filters of the K weighting for any sample rate: a shelf for the head, a high pass for the ear. */
const headShelf = (rate: number): Biquad => {
  const k = Math.tan((Math.PI * 1681.974450955533) / rate)
  const q = 0.7071752369554196
  const high = 10 ** (3.999843853973347 / 20)
  const middle = high ** 0.4996667741545416
  const a0 = 1 + k / q + k * k
  return [
    (high + (middle * k) / q + k * k) / a0,
    (2 * (k * k - high)) / a0,
    (high - (middle * k) / q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ]
}

const lowCut = (rate: number): Biquad => {
  const k = Math.tan((Math.PI * 38.13547087602444) / rate)
  const q = 0.5003270373238773
  const a0 = 1 + k / q + k * k
  return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]
}

const filtered = (samples: Float32Array, [b0, b1, b2, a1, a2]: Biquad): Float32Array => {
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  return samples.map((x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  })
}

const weighted = ({ rate, samples }: Sound): Float32Array =>
  filtered(filtered(samples, headShelf(rate)), lowCut(rate))

/** The loudest tenth of a second, in dB. A sound shorter than that is read as if silence followed it. */
const loudest = (sound: Sound): number => {
  const samples = weighted(sound)
  const window = Math.round(sound.rate * WINDOW_SECONDS)
  let sum = 0
  let most = 0
  samples.forEach((sample, index) => {
    sum += sample * sample
    const gone = samples[index - window] ?? 0
    sum -= gone * gone
    most = Math.max(most, sum)
  })
  return Decibels.ofPower(most / window)
}

export const Level = { loudest } as const
