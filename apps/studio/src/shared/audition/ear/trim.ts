import { Decibels } from './decibels'
import { Sound } from './sound'

/** Cuts a take to where it is heard. */

const STEP_SECONDS = 0.002
/** Under the loudest moment by this much, a sound has not begun; by the second, it is over. */
const BEGINS_DB = -32
const ENDS_DB = -44
/** What stands before the strike, so that its first edge is not cut. */
const LEAD_SECONDS = 0.002

/** The level of each two thousandths of a second, in dB. */
const levelsOf = ({ rate, samples }: Sound): readonly number[] => {
  const step = Math.round(rate * STEP_SECONDS)
  return Array.from({ length: Math.ceil(samples.length / step) }, (_, index) => {
    let power = 0
    for (let at = index * step; at < Math.min(samples.length, (index + 1) * step); at++)
      power += (samples[at] ?? 0) ** 2
    return Decibels.ofPower(power / step)
  })
}

/** The sound from its first to its last heard moment; an unheard one is empty. */
const trimmed = (sound: Sound): Sound => {
  const levels = levelsOf(sound)
  const loudest = Math.max(...levels)
  if (loudest <= -70) return Sound.slice(sound, 0, 0)
  const step = Math.round(sound.rate * STEP_SECONDS)
  const first = levels.findIndex((level) => level >= loudest + BEGINS_DB)
  const last = levels.findLastIndex((level) => level >= loudest + ENDS_DB)
  return Sound.slice(sound, first * step - Math.round(sound.rate * LEAD_SECONDS), (last + 1) * step)
}

/** This close under the loudest moment, a sound has struck. */
const STRUCK_DB = -6
/** What a take may keep before a strike that comes late, over what its cue allows, in seconds. */
const APPROACH_SECONDS = 0.02
const FADE_IN_SECONDS = 0.004

/** When a sound strikes, in seconds from its start. */
const strikeOf = (sound: Sound): number => {
  const levels = levelsOf(sound)
  const loudest = Math.max(...levels)
  return (
    Math.max(
      0,
      levels.findIndex((level) => level >= loudest + STRUCK_DB),
    ) * STEP_SECONDS
  )
}

/** The sound without the run-up that would have it heard late: it strikes within `seconds`, and a little. */
const struckWithin = (sound: Sound, seconds: number): Sound => {
  const late = strikeOf(sound) - seconds - APPROACH_SECONDS
  if (late <= 0) return sound
  const cut = Sound.slice(sound, Math.round(late * sound.rate), sound.samples.length)
  const fade = Math.round(FADE_IN_SECONDS * sound.rate)
  return {
    rate: cut.rate,
    samples: cut.samples.map((sample, index) => (index < fade ? (sample * index) / fade : sample)),
  }
}

export const Trim = { trimmed, struckWithin, strikeOf, levelsOf } as const
