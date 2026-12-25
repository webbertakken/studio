/**
 * Higher without shorter, and longer without lower (audition.md, Sounds): a sound is resampled to its pitch, then laid
 * out to its length in short overlapping pieces, each moved to where it fits the one before it best.
 */

const PIECE_SECONDS = 0.024
const FADE_SECONDS = 0.012
/** Below this the lengths are the same to the ear, and nothing is laid out anew. */
const SAME = 0.002
const SEARCH_STEP = 8
const COMPARE_STEP = 6

const at = (samples: Float32Array, index: number): number => samples[index] ?? 0

/** The samples played `speed` times as fast, and so higher. */
const resampled = (samples: Float32Array, speed: number): Float32Array =>
  Float32Array.from({ length: Math.max(1, Math.floor(samples.length / speed)) }, (_, index) => {
    const low = Math.floor(index * speed)
    const part = index * speed - low
    return at(samples, low) * (1 - part) + at(samples, low + 1) * part
  })

/** Where near `wish` a piece goes on best from the sound at `after`. */
const bestPlace = (samples: Float32Array, wish: number, after: number, piece: number): number => {
  const hop = piece >> 1
  const reach = hop >> 1
  let best = Math.min(wish, Math.max(0, samples.length - piece))
  let most = -Infinity
  for (let place = wish - reach; place <= wish + reach; place += SEARCH_STEP) {
    if (place < 0 || place + piece > samples.length) continue
    let likeness = 0
    for (let index = 0; index < hop; index += COMPARE_STEP)
      likeness += at(samples, place + index) * at(samples, after + index)
    if (likeness > most) {
      most = likeness
      best = place
    }
  }
  return best
}

const laidOut = (samples: Float32Array, wanted: number, rate: number): Float32Array => {
  const ratio = samples.length / wanted
  const made = new Float32Array(wanted)
  if (Math.abs(ratio - 1) < SAME) {
    made.set(samples.subarray(0, wanted))
    return made
  }
  const piece = Math.round(PIECE_SECONDS * rate)
  const hop = piece >> 1
  // The strike itself stays as it was: only what follows it is laid out anew.
  let from = 0
  for (let to = 0; to < wanted; to += hop) {
    from = to === 0 ? 0 : bestPlace(samples, Math.round(to * ratio), from + hop, piece)
    for (let index = 0; index < piece && to + index < wanted; index += 1) {
      const rising = to === 0 ? 1 : index / hop
      const weight = index < hop ? rising : 1 - (index - hop) / hop
      made[to + index] = at(made, to + index) + at(samples, from + index) * weight
    }
  }
  return made
}

const faded = (samples: Float32Array, rate: number): Float32Array => {
  const fade = Math.min(samples.length, Math.round(FADE_SECONDS * rate))
  return samples.map((sample, index) => sample * Math.min(1, (samples.length - 1 - index) / fade))
}

/** The samples at `semitones` higher or lower and `stretch` times as long. */
export const bentSamples = (
  samples: Float32Array,
  rate: number,
  { semitones, stretch }: { readonly semitones: number; readonly stretch: number },
): Float32Array => {
  if (semitones === 0 && stretch === 1) return samples
  const wanted = Math.max(1, Math.round(samples.length * stretch))
  return faded(laidOut(resampled(samples, 2 ** (semitones / 12)), wanted, rate), rate)
}
