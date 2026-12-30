import type { JudgeSubject } from '../types/audioJudge'

/**
 * How much each thing a judge says weighs (docs/specs/009-generation/audio-judges.md, "From answers to an order"), one
 * row a judge and what it hears, by the model's id in the registry. The benchmark fills the rows; a judge without one
 * is weighed by the plain ones. A score is a plain sum of the numbers themselves, never of places in a hearing.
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
  /** Two scores nearer than this are a tie: how far one judge's score of the same take wanders. */
  readonly wobble: number
  /** From this fit on a take is good enough to be shown. */
  readonly goodEnough: number
  /** From this likeness on two takes are too alike: what two tries of the same words usually reach. */
  readonly tooAlike: number
}

type Rows = Readonly<Record<JudgeSubject, JudgeWeights>>

const SHARED = { fit: 1, likeness: 2, wobble: 0.03, goodEnough: 0.6, tooAlike: 0.9 }

const PLAIN: Rows = {
  sound: { ...SHARED, production: 0.06, enjoyment: 0 },
  music: { ...SHARED, production: 0, enjoyment: 0.2 },
}

const MEASURED: Readonly<Record<string, Rows>> = {}

export const JudgeWeights = {
  of: (judge: string | null, subject: JudgeSubject): JudgeWeights =>
    (MEASURED[judge ?? ''] ?? PLAIN)[subject],
} as const
