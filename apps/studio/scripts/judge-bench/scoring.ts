import type { WholeTake } from './answers.ts'
import type { Asked, BenchCase, Truth } from './matter.ts'
import { mean, pairsRight, spearman, wins } from './measures.ts'

/** From what a judge said to how often it was right, case by case, for any way to weigh what it said. */

/** What was said of one take, with the questions it was asked. */
export type Said = {
  readonly take: WholeTake
  readonly asked: Pick<Asked, 'questions'>
  /** The centre of its spectrum in hertz, as the matter's maker measured it. */
  readonly centroid: number
}

/**
 * What a score is made of. `likeness` and `enjoyment` count by their place in the case, as the studio counts them;
 * `cosine` and `liking` are the same two themselves, which say how much nearer one take is.
 */
export type Mix = Readonly<Partial<Record<Part, number>>>
const PARTS = [
  'fit',
  'weakest',
  'likeness',
  'cosine',
  'liking',
  'enjoyment',
  'production',
  'seconds',
  'dullness',
] as const
export type Part = (typeof PARTS)[number]
const BY_PLACE: ReadonlySet<Part> = new Set(['likeness', 'enjoyment'])

/** The ways to weigh that are compared; each alone, and what the studio does. */
export const MIXES = {
  judge: { fit: 1 },
  weakest: { weakest: 1 },
  likeness: { likeness: 1 },
  production: { production: 1 },
  enjoyment: { enjoyment: 1 },
  length: { seconds: 1 },
  dullness: { dullness: 1 },
  even: { fit: 0.6, weakest: 0.25, likeness: 0.1, enjoyment: 0.05 },
  'judge+likeness': { fit: 0.5, weakest: 0.2, likeness: 0.3 },
  // Fixed for the counting judge on the cases kept aside.
  sum: { fit: 1, cosine: 2, production: 0.06 },
  // For songs: too few were kept aside, so it was chosen on four fifths of them and tried on the fifth left out.
  'sum of songs': { fit: 1, cosine: 2, liking: 0.2 },
} as const satisfies Readonly<Record<string, Mix>>

const placesOf = (values: readonly number[]): readonly number[] =>
  values.map((value) =>
    values.length < 2
      ? 0.5
      : (values.filter((other) => other < value).length +
          (values.filter((other) => other === value).length - 1) / 2) /
        (values.length - 1),
  )

/**
 * How far each question is met: every one counts, and what silence gave is taken off nothing
 * (docs/specs/009-generation/audio-judges.md, "How a judge is asked").
 */
const metOf = ({ take, asked }: Pick<Said, 'take' | 'asked'>): readonly number[] =>
  asked.questions.map(({ id, wants }) => {
    const yes = take.answers[id] ?? 0.5
    return wants === 'yes' ? yes : 1 - yes
  })

const weakestOf = (met: readonly number[]): number =>
  mean(met.toSorted((one, other) => one - other).slice(0, Math.ceil(met.length / 4)))

/** The parts of one take's score. */
export const partsOf = (said: Said): Readonly<Record<Part, number>> => {
  const met = metOf(said)
  const { take, centroid } = said
  return {
    fit: mean(met),
    weakest: weakestOf(met),
    likeness: take.likeness ?? 0,
    cosine: take.likeness ?? 0,
    enjoyment: take.enjoyment,
    liking: take.enjoyment,
    production: take.production,
    seconds: take.measured.seconds,
    dullness: -centroid,
  }
}

/** The score of each take of a case, in their order. */
export const scoresOf = (
  takes: readonly Readonly<Record<Part, number>>[],
  mix: Mix,
): readonly number[] => {
  const columns = PARTS.flatMap((part) => {
    const weight = mix[part]
    if (weight === undefined) return []
    const values = takes.map((take) => take[part])
    return [{ weight, values: BY_PLACE.has(part) ? placesOf(values) : values }]
  })
  return takes.map((_, index) =>
    columns.reduce((sum, { weight, values }) => sum + weight * (values[index] ?? 0), 0),
  )
}

/** What a case tells: `right` is a share of pairs in the right order, or a rank correlation for ratings. */
export type Outcome = {
  readonly right: number | null
  /** Whether the best stood first, and in the upper half; what chance gives beside it. */
  readonly first?: { readonly hit: number; readonly chance: number; readonly upper: number }
  /** Against how well people said it fits. */
  readonly fits?: number | null
}

const firstOf = (names: readonly string[], scores: ReadonlyMap<string, number>, best: string) => {
  const own = scores.get(best) ?? 0
  const others = names.filter((name) => name !== best).map((name) => scores.get(name) ?? 0)
  const above = others.filter((score) => score > own).length
  const equal = others.filter((score) => score === own).length
  return {
    hit: above > 0 ? 0 : 1 / (equal + 1),
    chance: 1 / names.length,
    upper: above + equal / 2 < names.length / 2 ? 1 : 0,
  }
}

export const outcomeOf = (
  { takes }: Pick<BenchCase, 'takes'>,
  truth: Truth,
  scored: readonly number[],
): Outcome => {
  const names = takes.map(({ take }) => take)
  const scores = new Map(names.map((name, index) => [name, scored[index] ?? 0]))
  const of = (some: readonly string[]) => some.map((name) => scores.get(name) ?? 0)
  switch (truth.kind) {
    case 'order': {
      const right = truth.groups.flatMap((group, index) =>
        truth.groups
          .slice(index + 1)
          .flatMap((later) =>
            of(group).flatMap((one) => of(later).map((other) => wins(one, other))),
          ),
      )
      const [best, ...rest] = truth.groups[0] ?? []
      return {
        right: mean(right),
        ...(best !== undefined && rest.length === 0 ? { first: firstOf(names, scores, best) } : {}),
      }
    }
    case 'labels': {
      const made = (wanted: 0 | 1) => of(names.filter((name) => truth.labels[name] === wanted))
      return { right: pairsRight(made(1), made(0)) }
    }
    case 'pair':
      return { right: wins(scores.get(truth.better) ?? 0, scores.get(truth.worse) ?? 0) }
    case 'ratings': {
      const against = (by: 'quality' | 'fit') => {
        const rated = names.flatMap((name) => {
          const value = truth.ratings[name]?.[by]
          return typeof value === 'number' ? [{ name, value }] : []
        })
        return rated.length < 3
          ? null
          : spearman(
              of(rated.map(({ name }) => name)),
              rated.map(({ value }) => value),
            )
      }
      return { right: against('quality'), fits: against('fit') }
    }
    case 'held-out':
      return { right: null }
    default:
      return truth satisfies never
  }
}
