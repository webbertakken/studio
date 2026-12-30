import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import { Take } from '../../../../shared/audition/take'
import type { CastingMatter } from '../../../../shared/casting/castingMatter'
import type { OrderedTake } from '../../../../shared/casting/castingWork'
import { Json } from '../../../../shared/kernel'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import type { WorkerMusicTaskPayload } from '../../../../shared/types/music'
import { decodeSongMeta, MUSIC_EXTENSION, MUSIC_MODEL_ID } from '../../../../shared/types/music'
import {
  SOUND_EXTENSION,
  SOUND_MODEL_ID,
  type WorkerSoundTaskPayload,
} from '../../../../shared/types/sound'

/**
 * How the takes of a casting are made (docs/specs/010-audition/castings.md, Sounds; Music): what a machine is asked for,
 * and what becomes of the file it sends. A sound is cut, levelled and gated here; a song stays as it came, and is gated
 * by what the worker measures as it is heard.
 */

/** A file as it goes into the folder of its game, or why it does not. */
export type FinishedTake =
  | {
      readonly data: ArrayBuffer
      readonly ext: string
      readonly seconds: number
    }
  | { readonly why: string; readonly isLost: boolean }

type Maker = {
  /** The kind of its jobs, which is the folder their files come in. */
  readonly kind: 'sound' | 'music'
  readonly model: string
  readonly ext: string
  /** So many files are finished in one step. */
  readonly aStep: number
}

const MAKERS: Readonly<Record<JudgeSubject, Maker>> = {
  // Each takes some hundredths of a second of the Worker's time.
  sound: { kind: 'sound', model: SOUND_MODEL_ID, ext: SOUND_EXTENSION, aStep: 3 },
  // Each is some megabytes, which are only read and written.
  music: { kind: 'music', model: MUSIC_MODEL_ID, ext: MUSIC_EXTENSION, aStep: 2 },
}

export const makerOf = (subject: JudgeSubject): Maker => MAKERS[subject]

export const taskOf = (
  matter: CastingMatter,
  { prompt, seed }: OrderedTake,
): WorkerSoundTaskPayload | WorkerMusicTaskPayload =>
  matter.subject === 'sound'
    ? {
        kind: 'sound',
        ext: SOUND_EXTENSION,
        prompt,
        seed,
        loop: matter.brief.cue.loop,
        seconds: Take.askedSeconds(matter.brief.cue),
      }
    : {
        kind: 'music',
        ext: MUSIC_EXTENSION,
        caption: prompt,
        seed,
        duration: matter.brief.cue.seconds,
      }

/** How long the machine says a song is; what was asked when it does not say. */
const secondsOf = (meta: string | null, asked: number): number => {
  const parsed = Json.parse(meta ?? '')
  const said = parsed.ok ? decodeSongMeta(parsed.value) : parsed
  return (said.ok ? said.value.seconds : null) ?? asked
}

export const finishTake = (
  matter: CastingMatter,
  made: ArrayBuffer,
  meta: string | null,
): FinishedTake => {
  if (matter.subject === 'music')
    return { data: made, ext: MUSIC_EXTENSION, seconds: secondsOf(meta, matter.brief.cue.seconds) }
  const { strikesWithin, ...cue } = matter.brief.cue
  const ready = Take.ready(new Uint8Array(made), {
    ...cue,
    ...(strikesWithin === undefined ? {} : { strikesWithin }),
  })
  if (ready === null) return { why: 'what came is no sound', isLost: true }
  return ready.faults.length > 0
    ? { why: ready.faults.join(', '), isLost: false }
    : { data: ready.wav.buffer, ext: SOUND_EXTENSION, seconds: ready.seconds }
}

/** Where the file of a job lies as it came. */
export const rawFileOf = (subject: JudgeSubject, job: string, ext: string | null): string =>
  `${AUDITION_FOLDER}/${MAKERS[subject].kind}/${job}/latest.${ext ?? MAKERS[subject].ext}`
