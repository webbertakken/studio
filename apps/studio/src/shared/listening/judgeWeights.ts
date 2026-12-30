import type { JudgeSubject } from '../types/audioJudge'

/**
 * How much each thing a judge says weighs (docs/specs/009-generation/audio-judges.md, "From answers to an order"), one
 * row a judge and what it hears, by the model's id in the registry. The benchmark fills the rows. A score is a plain sum of the numbers themselves, never of places in a hearing.
 */
export type JudgeWeights = {
  /** What a take meets of its questions, 0 to 1: this leads. */
  readonly fit: number
  /** Its likeness to the captions, -1 to 1. */
  readonly likeness: number
  /** How well it is made, 1 to 10. */
  readonly production: number
  /** How pleasant it is, 1 to 10. */
  readonly enjoyment: number
  /** Two scores nearer than this are a tie: of such a pair the higher one is the better about 60 times in 100. */
  readonly wobble: number
  /**
   * From this score on a take is good enough to be shown. A weak line for sounds: it keeps 59 of 100 that were made for
   * a brief, and turns away 76 of 100 that were not.
   */
  readonly goodEnough: number
  /** From this likeness on two takes are too alike: what two tries of the same words usually reach. */
  readonly tooAlike: number
}

type Rows = Readonly<Record<JudgeSubject, JudgeWeights>>

const COUNTING: Rows = {
  sound: {
    fit: 1,
    likeness: 2,
    production: 0.06,
    enjoyment: 0,
    wobble: 0.03,
    goodEnough: 1.46,
    tooAlike: 0.95,
  },
  music: {
    fit: 1,
    likeness: 2,
    production: 0,
    enjoyment: 0.2,
    wobble: 0.03,
    goodEnough: 2.49,
    // Not measured for songs: the line of the sounds.
    tooAlike: 0.95,
  },
}

const MEASURED: Readonly<Record<string, Rows>> = { 'counting-judge': COUNTING }

/** Of every other judge no line is measured: it is weighed as the counting judge is, which is a guess. */
const UNMEASURED = COUNTING

export const JudgeWeights = {
  of: (judge: string | null, subject: JudgeSubject): JudgeWeights =>
    (MEASURED[judge ?? ''] ?? UNMEASURED)[subject],
} as const
