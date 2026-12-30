/**
 * How much each thing a judge says weighs (docs/specs/009-generation/audio-judges.md, "From answers to an order"), one
 * row a judge, by the model's id in the registry. The benchmark fills the rows; a judge without one is weighed evenly.
 */
export type JudgeWeights = {
  /** What a take meets of its questions: this leads. */
  readonly fit: number
  /** What it meets of the questions it meets worst. */
  readonly weakest: number
  /** Its place in the hearing by likeness to the captions. */
  readonly likeness: number
  /** Its place in the hearing by how pleasant it is. */
  readonly enjoyment: number
  /** Two scores nearer than this are a tie: how far one judge's score of the same take wanders. */
  readonly wobble: number
  /** From this fit on a take is good enough to be shown. */
  readonly goodEnough: number
  /** From this likeness on two takes are too alike: what two tries of the same words usually reach. */
  readonly tooAlike: number
}

const EVEN: JudgeWeights = {
  fit: 0.6,
  weakest: 0.25,
  likeness: 0.1,
  enjoyment: 0.05,
  wobble: 0.03,
  goodEnough: 0.6,
  tooAlike: 0.9,
}

const MEASURED: Readonly<Record<string, JudgeWeights>> = {}

export const JudgeWeights = {
  even: EVEN,
  of: (judge: string): JudgeWeights => MEASURED[judge] ?? EVEN,
} as const
