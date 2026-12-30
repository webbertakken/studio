/**
 * The contract of a hearing (docs/specs/009-generation/audio-judges.md, "The job"): an `audio_judge` job hands a judge
 * what a sound or a song is for, questions that are answered by yes or no, and takes; the judge answers in JSON.
 * Mirrored in the worker's Rust types.
 */
import { Codec, type Decoder, isPlainObject } from '../kernel'

export const JUDGE_SUBJECTS = ['sound', 'music'] as const
export type JudgeSubject = (typeof JUDGE_SUBJECTS)[number]

export const JudgeLimits = {
  /** The longest brief, in characters. */
  brief: 4_000,
  questions: 16,
  /** The longest question, in characters. */
  ask: 200,
  captions: 6,
  /** The longest caption, in characters: what a model of sounds and words reads of one. */
  caption: 400,
  /** The most takes of one hearing: songs take minutes each. */
  takes: { sound: 64, music: 24 },
  notes: 24,
  /** The bytes of a take's print. */
  print: 512,
} as const

/** One thing to listen for: `wants` is `no` for what must not be heard. */
export type JudgeQuestion = {
  readonly id: string
  readonly ask: string
  readonly wants: 'yes' | 'no'
}

export type JudgeTake = {
  readonly id: string
  /** Where the worker brings it in from while the job is in flight. */
  readonly url: string
}

export type AudioJudgeTask = {
  readonly kind: 'audio_judge'
  readonly subject: JudgeSubject
  readonly brief: string
  readonly questions: readonly JudgeQuestion[]
  /** Sentences that describe the wanted sound, for the likeness of sound and words. */
  readonly captions: readonly string[]
  readonly takes: readonly JudgeTake[]
  /** For how many of the best takes the judge writes notes. */
  readonly notes: number
}

const text = (most: number): Decoder<string> =>
  Codec.parsed(
    (value) =>
      typeof value === 'string' && value.trim() !== '' && value.length <= most ? value : null,
    `words of at most ${most} characters`,
  )

const id: Decoder<string> = Codec.parsed(
  (value) => (typeof value === 'string' && /^[A-Za-z0-9._-]{1,96}$/.test(value) ? value : null),
  'an id of letters, digits, points, dashes and underscores',
)

/** A list of `least` to `most`. */
const listOf =
  <Item>(item: Decoder<Item>, least: number, most: number): Decoder<readonly Item[]> =>
  (value) => {
    const list = Codec.array(item)(value)
    if (!list.ok || (list.value.length >= least && list.value.length <= most)) return list
    return { ok: false, violation: { message: `Expected ${least} to ${most} of them` } }
  }

/** A list in which every id stands once. */
const apart =
  <Item extends { readonly id: string }>(
    list: Decoder<readonly Item[]>,
  ): Decoder<readonly Item[]> =>
  (value) => {
    const read = list(value)
    if (!read.ok || new Set(read.value.map((one) => one.id)).size === read.value.length) return read
    return { ok: false, violation: { message: 'Expected every id once' } }
  }

export const decodeJudgeQuestions: Decoder<readonly JudgeQuestion[]> = apart(
  listOf(
    Codec.object({ id, ask: text(JudgeLimits.ask), wants: Codec.oneOf(['yes', 'no']) }),
    1,
    JudgeLimits.questions,
  ),
)

/** What a hearing asks, whoever brings the takes. */
export const judgeAskedFields = {
  subject: Codec.oneOf(JUDGE_SUBJECTS),
  brief: text(JudgeLimits.brief),
  questions: decodeJudgeQuestions,
  captions: listOf(text(JudgeLimits.caption), 0, JudgeLimits.captions),
  notes: Codec.wholeNumber(`a whole number from 0 to ${JudgeLimits.notes}`, 0, JudgeLimits.notes),
} as const

/** Why a hearing may not hold so many takes, or null when it may. */
export const takesRefusal = (subject: JudgeSubject, count: number): string | null => {
  const most = JudgeLimits.takes[subject]
  return count >= 1 && count <= most ? null : `a hearing of ${subject} takes 1 to ${most} takes`
}

const taskFields: Decoder<AudioJudgeTask> = Codec.object({
  kind: Codec.literal('audio_judge'),
  ...judgeAskedFields,
  takes: apart(listOf(Codec.object({ id, url: text(2_000) }), 1, JudgeLimits.takes.sound)),
})

/** A hearing, as it is queued and offered. */
export const decodeAudioJudgeTask: Decoder<AudioJudgeTask> = (value) => {
  const task = taskFields(value)
  const refusal = task.ok ? takesRefusal(task.value.subject, task.value.takes.length) : null
  return refusal === null ? task : { ok: false, violation: { message: refusal } }
}

/** What a song's measures say besides; tempo and key are null when it has no clear one. */
export type MeasuredMusic = {
  readonly bpm: number | null
  readonly key: string | null
  /** The loudest and the softest stretch of 3 seconds, in LUFS: the 95th and the 10th place of a hundred. */
  readonly loudest: number
  readonly softest: number
  /** How many dB its last and its first 50 ms differ, where the loop closes. */
  readonly seam: number
  /**
   * The loudest sample in each of 200 equal parts, 0 to 100 against the loudest of all; null from a worker that does
   * not say.
   */
  readonly shape: readonly number[] | null
}

/** What the worker measured of a take: no judge is asked what a meter can tell. */
export type MeasuredTake = {
  readonly seconds: number
  /** In LUFS, over the whole. */
  readonly loudness: number
  /** In dBFS. */
  readonly peak: number
  /** The share of its samples that stand at full scale. */
  readonly clipped: number
  /** After how many seconds it sounds. */
  readonly startsAt: number
  /** How many dB its last 50 ms lie under its loudest 50 ms. */
  readonly endsUnder: number
  /** How many dB what lies above 8 kHz is under the whole; null when the file holds nothing there. */
  readonly highUnder: number | null
  /** null for a sound. */
  readonly music: MeasuredMusic | null
}

/** A take as the judge heard it. */
export type HeardTake = {
  readonly id: string
  /** The probability of "yes", by question. */
  readonly answers: Readonly<Record<string, number>>
  /** Of the sound and the captions; null without captions. */
  readonly likeness: number | null
  /** Audiobox Aesthetics, 1 to 10. */
  readonly production: number
  readonly enjoyment: number
  /** The sound's embedding: 512 signed bytes, base64. */
  readonly print: string
  /** null unless notes were asked and it is among the best. */
  readonly heard: string | null
  readonly change: string | null
  /** null from a worker that does not measure. */
  readonly measured: MeasuredTake | null
}

export type FailedTake = { readonly id: string; readonly failed: string }

export type AudioJudgeResult = {
  readonly judge: string
  /** What the judge answered of silence, by question. */
  readonly silence: Readonly<Record<string, number>>
  readonly takes: readonly (HeardTake | FailedTake)[]
  readonly seconds: number
}

const probability: Decoder<number> = Codec.parsed(
  (value) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : null),
  'a share from 0 to 1',
)

/** Base64 of `JudgeLimits.print` bytes: 170 threes, and two bytes with one sign of padding. */
const PRINT = /^[A-Za-z0-9+/]{683}=$/

const print: Decoder<string> = Codec.parsed(
  (value) => (typeof value === 'string' && PRINT.test(value) ? value : null),
  `${JudgeLimits.print} bytes in base64`,
)

/** How many parts the shape of a song has. */
const SHAPE_PARTS = 200

const shape: Decoder<readonly number[]> = listOf(
  Codec.wholeNumber('a whole number from 0 to 100', 0, 100),
  SHAPE_PARTS,
  SHAPE_PARTS,
)

const measuredTake: Decoder<MeasuredTake> = Codec.object({
  seconds: Codec.number,
  loudness: Codec.number,
  peak: Codec.number,
  clipped: probability,
  startsAt: Codec.number,
  endsUnder: Codec.number,
  highUnder: Codec.nullable(Codec.number),
  music: Codec.nullable(
    Codec.object({
      bpm: Codec.nullable(Codec.number),
      key: Codec.nullable(Codec.string),
      loudest: Codec.number,
      softest: Codec.number,
      seam: Codec.number,
      shape: Codec.withDefault(Codec.nullable(shape), () => null),
    }),
  ),
})

export const decodeHeardTake: Decoder<HeardTake> = Codec.object({
  id: Codec.string,
  answers: Codec.record(probability),
  likeness: Codec.nullable(Codec.number),
  production: Codec.number,
  enjoyment: Codec.number,
  print,
  heard: Codec.nullable(Codec.string),
  change: Codec.nullable(Codec.string),
  measured: Codec.withDefault(Codec.nullable(measuredTake), () => null),
})

const failedTake: Decoder<FailedTake> = Codec.object({ id: Codec.string, failed: Codec.string })

/** What a worker answers a hearing. */
export const decodeAudioJudgeResult: Decoder<AudioJudgeResult> = Codec.object({
  judge: Codec.string,
  silence: Codec.record(probability),
  takes: Codec.array<HeardTake | FailedTake>((value) =>
    isPlainObject(value) && 'failed' in value ? failedTake(value) : decodeHeardTake(value),
  ),
  seconds: Codec.number,
})

const isFailed = (take: HeardTake | FailedTake): take is FailedTake => 'failed' in take

export const AudioJudgeResult = {
  isFailed,

  heardOf: ({ takes }: Pick<AudioJudgeResult, 'takes'>): readonly HeardTake[] =>
    takes.flatMap((take) => (isFailed(take) ? [] : [take])),

  /** The answer with every take of the hearing, in its order: one the judge passed over, or half answered, has failed. */
  of: (
    { questions, takes }: Pick<AudioJudgeTask, 'questions' | 'takes'>,
    result: AudioJudgeResult,
  ): AudioJudgeResult => {
    const said = new Map(result.takes.map((take) => [take.id, take]))
    return {
      ...result,
      takes: takes.map(({ id: take }) => {
        const answer = said.get(take)
        if (answer === undefined) return { id: take, failed: 'the judge said nothing of it' }
        if (isFailed(answer) || questions.every((one) => answer.answers[one.id] !== undefined))
          return answer
        return { id: take, failed: 'the judge left a question open' }
      }),
    }
  },
} as const
