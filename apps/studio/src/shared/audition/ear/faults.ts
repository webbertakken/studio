import { Decibels } from './decibels'
import type { Sound } from './sound'
import { Spectra } from './spectrum'
import { Trim } from './trim'

/**
 * What is wrong with a take as the model sent it, read before anyone hears it (docs/specs/010-audition/audition.md,
 * Sounds).
 */

export type Fault = 'silent' | 'static' | 'cut'

export type Fit = {
  /** The longest the cue may be heard, in seconds. */
  readonly seconds: number
  readonly loop: boolean
}

const TENTH = 0.1
/** A shot whose every tenth of a second lies this close to its loudest never falls quiet. */
const STATIC_SPREAD_DB = 24
/** Static is bright: the middle of its power lies above this, in hertz. */
const STATIC_BRIGHT = 3000
/** What is still sounding this close under the loudest where the cue ends is cut off, not over. */
const CUT_DB = -10
const FFT = 2048

const tenths = ({ rate, samples }: Sound): readonly number[] => {
  const size = Math.round(rate * TENTH)
  return Array.from({ length: Math.floor(samples.length / size) }, (_, index) =>
    Decibels.ofPower(
      samples
        .subarray(index * size, (index + 1) * size)
        .reduce((sum, sample) => sum + sample * sample, 0) / size,
    ),
  )
}

/** The frequency that halves the power of a sound, in hertz. */
const middleOf = ({ rate, samples }: Sound): number => {
  const spectra = Spectra.of(FFT)
  const total = new Float64Array(FFT / 2)
  for (let at = 0; at < samples.length; at += FFT) {
    spectra.at(samples, at).forEach((power, bin) => {
      total[bin] = (total[bin] ?? 0) + power
    })
  }
  const half = total.reduce((sum, power) => sum + power, 0) / 2
  let sum = 0
  const bin = total.findIndex((power) => (sum += power) >= half)
  return (Math.max(0, bin) * rate) / FFT
}

const isStatic = (raw: Sound): boolean => {
  const levels = tenths(raw)
  if (levels.length < 3) return false
  return (
    Math.max(...levels) - Math.min(...levels) < STATIC_SPREAD_DB && middleOf(raw) > STATIC_BRIGHT
  )
}

/** The faults of `raw`, a take as it was made; `heard` is the same take cut to where it is heard. */
const of = (raw: Sound, heard: Sound, fit: Fit): readonly Fault[] => {
  if (heard.samples.length === 0) return ['silent']
  if (fit.loop) return isStatic(raw) ? ['static'] : []
  const levels = Trim.levelsOf(heard)
  const loudest = Math.max(...levels)
  const perSecond = levels.length / (heard.samples.length / heard.rate)
  const end = levels.slice(
    Math.round((fit.seconds - 0.03) * perSecond),
    Math.round(fit.seconds * perSecond),
  )
  const isCut =
    heard.samples.length > fit.seconds * heard.rate && Math.max(...end, -200) > loudest + CUT_DB
  return [...(isStatic(raw) ? (['static'] as const) : []), ...(isCut ? (['cut'] as const) : [])]
}

export const Faults = { of } as const
