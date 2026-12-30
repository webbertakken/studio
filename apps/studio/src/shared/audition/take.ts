import type { MomentSound } from './cueSheet'
import { type Fault, Faults } from './ear/faults'
import { Finish } from './ear/finish'
import { Sound } from './ear/sound'
import { Trim } from './ear/trim'
import { Wav } from './ear/wav'

/**
 * From what the model sent to what is chosen from: a take cut to where it is heard, at the loudness of every other,
 * with what is wrong with it (docs/specs/010-audition/audition.md, Sounds).
 */

export type ReadyTake = {
  readonly faults: readonly Fault[]
  readonly wav: Uint8Array<ArrayBuffer>
  readonly seconds: number
}

/** The model answers whole seconds only: a fraction comes back as static. A loop is asked long enough to not repeat. */
const askedSeconds = ({ seconds, loop }: Pick<MomentSound, 'seconds' | 'loop'>): number =>
  Math.max(loop ? 4 : 1, Math.ceil(seconds))

/** The take of a WAV file for a cue, or null when the file is no WAV. */
const ready = (
  bytes: Uint8Array,
  cue: Pick<MomentSound, 'seconds' | 'strikesWithin' | 'loop'>,
): ReadyTake | null => {
  const raw = Wav.read(bytes)
  if (raw === null) return null
  const sounding = cue.loop ? raw : Trim.trimmed(raw)
  const heard =
    cue.loop || cue.strikesWithin === undefined
      ? sounding
      : Trim.struckWithin(sounding, cue.strikesWithin)
  const faults = Faults.of(raw, { sounding, heard }, cue)
  const done = Finish.levelled(cue.loop ? heard : Finish.within(heard, cue.seconds))
  return {
    faults,
    wav: Wav.write(done),
    seconds: Math.round(Sound.seconds(done) * 1000) / 1000,
  }
}

export const Take = { askedSeconds, ready } as const
