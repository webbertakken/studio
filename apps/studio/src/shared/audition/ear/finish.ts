import { Decibels } from './decibels'
import { Level } from './level'
import { Sound } from './sound'

/** Makes a take ready to be chosen: no longer than its cue, faded at its end, and as loud as every other. */

/** What every take is laid at, in K-weighted dB over its loudest tenth of a second. */
export const TAKE_LEVEL_DB = -20
/** A sample above this is bent towards full scale instead of cut off at it. */
const KNEE = 0.7
const FADE_SECONDS = 0.04
const LOUDEST_GAIN_DB = 40

/** The sound cut to `seconds`, its last hundredths faded so that no edge clicks. */
const within = (sound: Sound, seconds: number): Sound => {
  const length = Math.min(sound.samples.length, Math.round(seconds * sound.rate))
  const fade = Math.min(Math.round(FADE_SECONDS * sound.rate), Math.floor(length / 2))
  const samples = sound.samples.slice(0, length)
  for (let left = 0; left < fade; left++) {
    const at = length - 1 - left
    samples[at] = (samples[at] ?? 0) * Math.sin(((left / fade) * Math.PI) / 2) ** 2
  }
  return { rate: sound.rate, samples }
}

const bent = (sample: number): number => {
  const size = Math.abs(sample)
  if (size <= KNEE) return sample
  const room = 0.98 - KNEE
  return Math.sign(sample) * (KNEE + room * Math.tanh((size - KNEE) / room))
}

/** The gain that lays a sound at the level of every take, in dB. */
const gainOf = (sound: Sound): number =>
  Math.min(LOUDEST_GAIN_DB, TAKE_LEVEL_DB - Level.loudest(sound))

const levelled = (sound: Sound): Sound => {
  const once = Sound.scaled(sound, Decibels.toAmplitude(gainOf(sound)))
  const soft = { rate: sound.rate, samples: once.samples.map(bent) }
  // Bending a peak takes a little of the level with it: what is lost is given back once.
  const again = Sound.scaled(soft, Decibels.toAmplitude(gainOf(soft)))
  return { rate: sound.rate, samples: again.samples.map(bent) }
}

export const Finish = { within, levelled } as const
