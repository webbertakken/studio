import { refuse } from '../../../server/errors'
import { Heard } from '../../../shared/audition/ear/heard'
import { Wav } from '../../../shared/audition/ear/wav'
import type { SoundChoice } from '../../../shared/audition/soundChoice'
import { GameFiles } from './gameFiles'

/**
 * A chosen sound for the game that plays it (docs/specs/010-audition/audition.md, Who may open a game): a WAV file of
 * the sound as it was heard when it was chosen.
 */

type Chosen = Pick<SoundChoice['pool'][number], 'take' | 'semitones' | 'stretch' | 'gain'>

const finish = async (
  bucket: R2Bucket,
  gameId: string,
  { take, ...tuning }: Chosen,
): Promise<Uint8Array<ArrayBuffer>> => {
  const made = await GameFiles.read(bucket, gameId, take)
  if (made === null) return refuse(404, 'not_found', 'The file of this sound is gone')
  const sound = Wav.read(made)
  if (sound === null)
    return refuse(415, 'bad_asset', 'This sound is no WAV file of 16 bits, which a game takes back')
  return Wav.write(Heard.heard(sound, tuning))
}

export const FinishedSound = { finish } as const
