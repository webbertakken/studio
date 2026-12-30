import { AudioJudgeResult, type JudgeQuestion } from '../types/audioJudge'
import type { JudgeWeights } from './judgeWeights'

/**
 * From what a judge answered to an order (docs/specs/009-generation/audio-judges.md, "From answers to an order"). The
 * worker answers and the studio weighs, so that a weight changes without a release of the worker.
 */

export type WeighedTake = {
  readonly id: string
  /** 1 for the best; takes in a tie share a rank. */
  readonly rank: number
  /** Its own number, whoever is heard beside it: takes of two hearings can be compared by it. */
  readonly score: number
  /** How well it meets its questions, 0 to 1. */
  readonly fit: number
  /** How well it meets the quarter of them it meets worst. */
  readonly weakest: number
  readonly isGoodEnough: boolean
  /** How well it meets each question, 0 to 1. */
  readonly met: Readonly<Record<string, number>>
}

type Asked = {
  readonly questions: readonly JudgeQuestion[]
  readonly weights: JudgeWeights
}

const mean = (numbers: readonly number[]): number =>
  numbers.reduce((sum, one) => sum + one, 0) / Math.max(1, numbers.length)

/** How far an answer meets its question; one that was not answered says neither yes nor no. */
const metBy = (wants: JudgeQuestion['wants'], yes = 0.5): number =>
  wants === 'yes' ? yes : 1 - yes

const weakestOf = (met: readonly number[]): number =>
  mean(met.toSorted((one, other) => one - other).slice(0, Math.ceil(met.length / 4)))

/** Ranks of a list with the best first: whoever is nearer to the first of a tie than the wobble is in it. */
const ranked = <Take extends { readonly score: number }>(
  sorted: readonly Take[],
  wobble: number,
): readonly (Take & { readonly rank: number })[] => {
  let first = { rank: 1, score: sorted[0]?.score ?? 0 }
  return sorted.map((take, index) => {
    if (first.score - take.score >= wobble) first = { rank: index + 1, score: take.score }
    return { ...take, rank: first.rank }
  })
}

/** The takes that were heard, the best first. Every question counts, whatever the judge says of silence. */
const weigh = (
  result: Pick<AudioJudgeResult, 'takes'>,
  { questions, weights }: Asked,
): readonly WeighedTake[] => {
  const weighed = AudioJudgeResult.heardOf(result).map((take) => {
    const met = Object.fromEntries(
      questions.map(({ id, wants }) => [id, metBy(wants, take.answers[id])]),
    )
    const fit = mean(Object.values(met))
    return {
      id: take.id,
      score:
        weights.fit * fit +
        weights.likeness * (take.likeness ?? 0) +
        weights.production * take.production +
        weights.enjoyment * take.enjoyment,
      fit,
      weakest: weakestOf(Object.values(met)),
      isGoodEnough: fit >= weights.goodEnough,
      met,
    }
  })
  return ranked(
    weighed.toSorted((one, other) => other.score - one.score),
    weights.wobble,
  )
}

/** The questions a take meets best, and the one it meets worst, by id: why it stands where it stands. */
const reasonsOf = ({ met }: Pick<WeighedTake, 'met'>) => {
  const sorted = Object.entries(met)
    .toSorted(([, one], [, other]) => other - one)
    .map(([id]) => id)
  return { best: sorted.slice(0, 2), worst: sorted.length > 2 ? (sorted.at(-1) ?? null) : null }
}

export const Weighing = { weigh, reasonsOf } as const
