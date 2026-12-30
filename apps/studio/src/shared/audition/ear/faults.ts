import { Decibels } from './decibels'
import type { Sound } from './sound'
import { Spectra } from './spectrum'
import { Trim } from './trim'

/**
 * What is wrong with a take as the model sent it, read before anyone hears it (docs/specs/010-audition/audition.md,
 * Sounds).
 */

export type Fault = 'silent' | 'static' | 'clipped' | 'late' | 'cut'

export type Fit = {
  /** The longest the cue may be heard, in seconds. */
  readonly seconds: number
  /** The latest its loudest instant may come, in seconds. */
  readonly strikesWithin?: number | undefined
  readonly loop: boolean
}

const TENTH = 0.1
/** A shot whose every tenth of a second lies this close to its loudest never falls quiet. */
const STATIC_SPREAD_DB = 24
/** Static is bright: the middle of its power lies above this, in hertz. */
const STATIC_BRIGHT = 3000
/** What is still sounding this close under the loudest where the cue ends is cut off, not over. */
const CUT_DB = -10
/** So near its end a cut is looked for, in seconds. */
const END_SECONDS = 0.03
/** At full scale but for a hair, a sample was cut off flat; so large a share of them is heard as a crackle. */
const FULL_SCALE = 0.999
const CLIPPED_SHARE = 0.001
/** A strike this much later than its cue allows has a run-up of its own, which is another sound. */
const RUN_UP_SECONDS = 0.25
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

const isClipped = (raw: Sound, heard: Sound): boolean => {
  const flat = raw.samples.reduce((sum, one) => sum + (Math.abs(one) >= FULL_SCALE ? 1 : 0), 0)
  return flat > heard.samples.length * CLIPPED_SHARE
}

/** Whether it strikes after its cue is over, or after a run-up that its cue has no room for. */
const isLate = (sounding: Sound, { seconds, strikesWithin }: Fit): boolean =>
  Trim.strikeOf(sounding) > (strikesWithin === undefined ? seconds : strikesWithin + RUN_UP_SECONDS)

/** Whether its file ends while it still sounds. */
const isBrokenOff = (raw: Sound): boolean => {
  const levels = Trim.levelsOf(raw)
  const perSecond = levels.length / (raw.samples.length / raw.rate)
  return (
    Math.max(...levels.slice(-Math.round(END_SECONDS * perSecond))) > Math.max(...levels) + CUT_DB
  )
}

type Cut = {
  /** The take from its first to its last heard moment. */
  readonly sounding: Sound
  /** The same without a run-up its cue has no room for. */
  readonly heard: Sound
}

/** The faults of `raw`, a take as it was made. */
const of = (raw: Sound, { sounding, heard }: Cut, fit: Fit): readonly Fault[] => {
  if (heard.samples.length === 0) return ['silent']
  const always = [
    ...(isStatic(raw) ? (['static'] as const) : []),
    ...(isClipped(raw, heard) ? (['clipped'] as const) : []),
  ]
  if (fit.loop) return always
  const levels = Trim.levelsOf(heard)
  const loudest = Math.max(...levels)
  const perSecond = levels.length / (heard.samples.length / heard.rate)
  const end = levels.slice(
    Math.round((fit.seconds - END_SECONDS) * perSecond),
    Math.round(fit.seconds * perSecond),
  )
  const isCut =
    heard.samples.length > fit.seconds * heard.rate
      ? Math.max(...end, -200) > loudest + CUT_DB
      : isBrokenOff(raw)
  return [
    ...always,
    ...(isLate(sounding, fit) ? (['late'] as const) : []),
    ...(isCut ? (['cut'] as const) : []),
  ]
}

export const Faults = { of } as const
