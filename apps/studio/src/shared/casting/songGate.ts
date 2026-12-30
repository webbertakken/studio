import { type MeasuredTake } from '../types/audioJudge'

/**
 * What is plainly wrong with a song, by what the worker measured as it was heard (docs/specs/010-audition/castings.md,
 * Music): the studio cannot read an MP3, so the gate of songs stands behind their hearing.
 */

/** The longest song a judge hears whole, in seconds. */
export const SONG_MOST = 290

type SongCue = {
  /** How long it was asked to be, in seconds. */
  readonly seconds: number
  readonly loop: boolean
}

/** Under this a whole song is not heard, in LUFS; the song model levels its songs at -16. */
const SILENT_LUFS = -45
/** So large a share of samples at full scale is heard as a crackle. */
const CLIPPED_SHARE = 0.001
/** Songs that ended by themselves lay 33 dB and more under their loudest, those that were broken off 23 at most. */
const ENDS_UNDER_DB = 30
/** Two neighbouring moments of one groove differ by less; a loop that fades out into a loud beginning, by 40 and more. */
const SEAM_DB = 30
/** How far its length may lie from what was asked. */
const LENGTH = { least: 0.75, most: 1.25 } as const

const faultOf = (
  { seconds, loudness, clipped, endsUnder, music }: MeasuredTake,
  cue: SongCue | null,
): string | null => {
  if (loudness < SILENT_LUFS) return 'silent'
  if (clipped > CLIPPED_SHARE) return 'clipped'
  if (cue === null) return seconds > SONG_MOST ? 'too long' : null
  if (seconds < cue.seconds * LENGTH.least) return 'too short'
  if (seconds > Math.min(cue.seconds * LENGTH.most, SONG_MOST)) return 'too long'
  if (!cue.loop && endsUnder < ENDS_UNDER_DB) return 'it breaks off at its end'
  return cue.loop && music !== null && music.seam > SEAM_DB ? 'its loop jumps' : null
}

export const SongGate = { faultOf } as const
