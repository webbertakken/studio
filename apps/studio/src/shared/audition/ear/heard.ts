import type { BentSound } from '../soundChoice'
import { bentSamples } from './bend'
import { Decibels } from './decibels'
import { Level } from './level'
import { Sound } from './sound'

/**
 * How a sound is heard when it is chosen (docs/specs/010-audition/audition.md, Loudness): at its pitch and its length,
 * and as loud as every other, times its own gain. The page plays it so, and its game takes it back so.
 */

/** Where every sound is laid, in K-weighted dB over its loudest tenth of a second: low enough for a sharp strike. */
export const HEARD_DB = -26.6

type Tuning = Pick<BentSound, 'semitones' | 'stretch'> & {
  /** How loud beside the others: 1 is as loud as they are. */
  readonly gain: number
}

/** What a sound that was measured is multiplied by: never past what a speaker can say. */
const gainOf = (
  { level, peak }: { readonly level: number; readonly peak: number },
  gain: number,
): number => Math.min(Decibels.toAmplitude(HEARD_DB - level) * gain, 1 / Math.max(peak, 1e-6))

const heard = (sound: Sound, { gain, ...bend }: Tuning): Sound => {
  const measured = { level: Level.loudest(sound), peak: Sound.peak(sound) }
  const samples = bentSamples(sound.samples, sound.rate, bend)
  return Sound.scaled({ rate: sound.rate, samples }, gainOf(measured, gain))
}

export const Heard = { gainOf, heard } as const
