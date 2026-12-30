/** What the routes of a hearing take and answer (docs/specs/009-generation/audio-judges.md, "The job"). */
import { Codec, type Decoder } from '../kernel'
import {
  type AudioJudgeResult,
  type AudioJudgeTask,
  decodeAudioJudgeResult,
  decodeJudgeQuestions,
  JUDGE_SUBJECTS,
  judgeAskedFields,
  JudgeLimits,
  type JudgeQuestion,
  type JudgeSubject,
} from '../types/audioJudge'
import type { WeighedTake } from './weighing'

/** The largest file a hearing takes: three minutes of 48 kHz stereo 16-bit WAV fit. */
export const HEARD_FILE_MOST = 40_000_000

/** An uploaded file by its bytes. */
const HEARD_FILE = /^[0-9a-f]{64}\.(?:wav|mp3)$/

export const isHeardFile = (value: unknown): value is string =>
  typeof value === 'string' && HEARD_FILE.test(value)

/** What a hearing asks, and the files it hears: each by the name its upload answered. */
export type AskedHearing = Omit<AudioJudgeTask, 'kind' | 'takes'> & {
  readonly takes: readonly { readonly id: string; readonly file: string }[]
}

export const decodeAskedHearing: Decoder<AskedHearing> = Codec.object({
  ...judgeAskedFields,
  takes: Codec.array(
    Codec.object({
      id: Codec.string,
      file: Codec.parsed((value) => (isHeardFile(value) ? value : null), 'an uploaded file'),
    }),
  ),
})

/** A hearing as whoever asked for it reads it. */
export type HearingView = {
  readonly id: string
  readonly status: 'queued' | 'claimed' | 'done' | 'failed'
  /** The registry's id of the judge. */
  readonly model: string
  readonly subject: JudgeSubject
  readonly questions: readonly JudgeQuestion[]
  readonly error: string | null
  readonly result: AudioJudgeResult | null
  /** The takes from the best to the worst, as the studio weighs the answers; empty when no question counted. */
  readonly order: readonly WeighedTake[]
}

export const decodeHearingView: Decoder<HearingView> = Codec.object({
  id: Codec.string,
  status: Codec.oneOf(['queued', 'claimed', 'done', 'failed']),
  model: Codec.string,
  subject: Codec.oneOf(JUDGE_SUBJECTS),
  questions: decodeJudgeQuestions,
  error: Codec.nullable(Codec.string),
  result: Codec.nullable(decodeAudioJudgeResult),
  order: Codec.array(
    Codec.object({
      id: Codec.string,
      rank: Codec.number,
      score: Codec.number,
      fit: Codec.number,
      weakest: Codec.number,
      isPoor: Codec.boolean,
      isGoodEnough: Codec.boolean,
      met: Codec.record(Codec.number),
    }),
  ),
})

/** The questions of a hearing nobody wrote questions for: general ones, which say less than those of its brief. */
export const PLAIN_QUESTIONS: Readonly<Record<JudgeSubject, readonly JudgeQuestion[]>> = {
  sound: [
    { id: 'fits', ask: 'Does this sound fit what it is for?', wants: 'yes' },
    { id: 'clean', ask: 'Is it one clear sound?', wants: 'yes' },
    { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
    { id: 'music', ask: 'Is there music?', wants: 'no' },
  ],
  music: [
    { id: 'fits', ask: 'Does this music fit what it is for?', wants: 'yes' },
    { id: 'behind', ask: 'Does it stay in the background?', wants: 'yes' },
    { id: 'voice', ask: 'Is there a singing or speaking voice?', wants: 'no' },
  ],
}

export { JudgeLimits }
