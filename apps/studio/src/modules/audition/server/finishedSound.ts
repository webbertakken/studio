import { refuse } from '../../../server/errors'
import { bentSamples } from '../../../shared/audition/ear/bend'
import { Sound } from '../../../shared/audition/ear/sound'
import { Wav } from '../../../shared/audition/ear/wav'
import type { SoundChoice } from '../../../shared/audition/soundChoice'
import { GameFiles } from './gameFiles'

/**
 * A chosen sound as its game plays it (docs/specs/010-audition/audition.md, Who may open a game): at the pitch and the
 * length it was heard at when it was chosen. The game sets its loudness, as it does for every sound of its own.
 */

type ChosenBend = Pick<SoundChoice['pool'][number], 'take' | 'semitones' | 'stretch'>

const finish = async (
  bucket: R2Bucket,
  gameId: string,
  { take, ...bend }: ChosenBend,
): Promise<Uint8Array<ArrayBuffer>> => {
  const made = await GameFiles.read(bucket, gameId, take)
  if (made === null) return refuse(404, 'not_found', 'The file of this sound is gone')
  if (bend.semitones === 0 && bend.stretch === 1) return made
  const sound = Wav.read(made)
  if (sound === null)
    return refuse(415, 'bad_asset', 'Only a WAV file of 16 bits can be bent: choose it as made')
  const samples = bentSamples(sound.samples, sound.rate, bend)
  // Laid out anew a sound can swell past full scale, where a file would cut it off.
  const loudest = Math.max(1, Sound.peak({ rate: sound.rate, samples }))
  return Wav.write({ rate: sound.rate, samples: samples.map((sample) => sample / loudest) })
}

export const FinishedSound = { finish } as const
