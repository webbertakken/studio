import { AudioJudgeResult, type HeardTake, type JudgeQuestion } from '../types/audioJudge'
import type { JudgeWeights } from './judgeWeights'
import { Prints } from './prints'
import type { Taste } from './taste'

/**
 * From what a judge answered to an order (docs/specs/009-generation/audio-judges.md, "From answers to an order"). The
 * worker answers and the studio weighs, so that a weight changes without a release of the worker.
 */

export type WeighedTake = {
  readonly id: string
  /** 1 for the best; takes in a tie share a rank. */
  readonly rank: number
  readonly score: number
  /** How well it meets its questions, 0 to 1. */
  readonly fit: number
  /** How well it meets the quarter of them it meets worst. */
  readonly weakest: number
  /** Among the worst fifth of the hearing by production: it falls away. */
  readonly isPoor: boolean
  readonly isGoodEnough: boolean
  /** How well it meets each question that counts, 0 to 1. */
  readonly met: Readonly<Record<string, number>>
}

export type Weighed = {
  /** The best first. Empty when no question counted: then the judge has told nothing. */
  readonly takes: readonly WeighedTake[]
  /** The questions that counted; the judge says yes to the others whatever it hears. */
  readonly counted: readonly string[]
}

type Asked = {
  readonly questions: readonly JudgeQuestion[]
  readonly weights: JudgeWeights
  readonly taste?: Taste
}

/** From this probability on, a judge says yes. */
const YES = 0.5
/** The share of a hearing that falls away by production. */
const POOR_SHARE = 0.2

const mean = (numbers: readonly number[]): number =>
  numbers.reduce((sum, one) => sum + one, 0) / Math.max(1, numbers.length)

/**
 * How far an answer meets its question. What silence gave is no hearing, so it is taken off the "yes", for what must
 * not be heard as well: a judge that leans to yes would else find a voice everywhere.
 */
const metBy = (wants: JudgeQuestion['wants'], yes: number, ofSilence: number): number => {
  const heard = Math.max(0, (yes - ofSilence) / (1 - ofSilence))
  return wants === 'yes' ? heard : 1 - heard
}

/** Each value's place among all of them: the share that lies under it, those equal to it counted half. */
const placesOf = (values: readonly number[]): readonly number[] =>
  values.map((value) =>
    values.length < 2
      ? 0.5
      : (values.filter((other) => other < value).length +
          (values.filter((other) => other === value).length - 1) / 2) /
        (values.length - 1),
  )

const weakestOf = (met: readonly number[]): number =>
  mean(met.toSorted((one, other) => one - other).slice(0, Math.ceil(met.length / 4)))

/** The mean of the parts that are there, each by its weight. */
const weighted = (parts: readonly { readonly value: number | null; readonly weight: number }[]) => {
  const there = parts.flatMap(({ value, weight }) => (value === null ? [] : [{ value, weight }]))
  const whole = there.reduce((sum, { weight }) => sum + weight, 0)
  return there.reduce((sum, { value, weight }) => sum + value * weight, 0) / whole
}

/** The production under which a take falls away: so many lie under it, and never one of those equal to it. */
const poorUnder = (takes: readonly HeardTake[]): number => {
  const sorted = takes.map((take) => take.production).toSorted((one, other) => one - other)
  return sorted[Math.floor(sorted.length * POOR_SHARE)] ?? -Infinity
}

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

const weigh = (
  result: Pick<AudioJudgeResult, 'silence' | 'takes'>,
  { questions, weights, taste }: Asked,
): Weighed => {
  const counted = questions.filter(({ id }) => (result.silence[id] ?? 0) < YES)
  const takes = AudioJudgeResult.heardOf(result)
  if (counted.length === 0) return { takes: [], counted: [] }
  const likenesses = placesOf(takes.map((take) => take.likeness ?? 0))
  const enjoyments = placesOf(takes.map((take) => take.enjoyment))
  const liked =
    taste === undefined ? [] : placesOf(takes.map(({ print }) => taste.of(Prints.read(print))))
  const poor = poorUnder(takes)
  const weighed = takes.map((take, index) => {
    const met = Object.fromEntries(
      counted.map(({ id, wants }) => [
        id,
        metBy(wants, take.answers[id] ?? 0, result.silence[id] ?? 0),
      ]),
    )
    const [fit, weakest] = [mean(Object.values(met)), weakestOf(Object.values(met))]
    const score = weighted([
      { value: fit, weight: weights.fit },
      { value: weakest, weight: weights.weakest },
      {
        value: take.likeness === null ? null : (likenesses[index] ?? null),
        weight: weights.likeness,
      },
      { value: enjoyments[index] ?? null, weight: weights.enjoyment },
      { value: liked[index] ?? null, weight: weights.fit * (taste?.share ?? 0) },
    ])
    return {
      id: take.id,
      score,
      fit,
      weakest,
      isPoor: take.production < poor,
      isGoodEnough: fit >= weights.goodEnough,
      met,
    }
  })
  const sorted = weighed.toSorted((one, other) => other.score - one.score)
  return { takes: ranked(sorted, weights.wobble), counted: counted.map(({ id }) => id) }
}

/** The questions a take meets best, and the one it meets worst, by id: why it stands where it stands. */
const reasonsOf = ({ met }: Pick<WeighedTake, 'met'>) => {
  const sorted = Object.entries(met)
    .toSorted(([, one], [, other]) => other - one)
    .map(([id]) => id)
  return { best: sorted.slice(0, 2), worst: sorted.length > 2 ? (sorted.at(-1) ?? null) : null }
}

export const Weighing = { weigh, reasonsOf } as const
