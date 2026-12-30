import type { JudgeSubject } from '../types/audioJudge'
import {
  type BenchedJudge,
  type BenchNumbers,
  type BenchScore,
  type Interval,
  JudgeBenchmark,
} from './judgeBenchmark'

/**
 * What a person reads off a benchmark (docs/specs/009-generation/audio-judges.md, "Benchmark"): each test, and of each
 * judge how many it gets right of ten, as a range. What the reader sees is what decides whether it may be luck.
 */

/** The mix of a judge's answers the studio orders takes by. */
const MIX: Readonly<Record<JudgeSubject, string>> = { sound: 'sum', music: 'sum of songs' }

/**
 * `sure`: it does better than a coin. `luck`: a coin could have done it. `part`: it does better on what it heard, and
 * that was not all of it, so it never looks as sure as one that heard everything.
 */
export type Sure = 'sure' | 'part' | 'luck'

export type Mark = {
  /** So many right of ten, at the least and at the most. */
  readonly low: number
  readonly high: number
  readonly sure: Sure
  readonly heard: number
  readonly of: number
}

export type BenchTest = {
  readonly id: string
  /** `alike`: whether its marks run like those of people, which has no right and wrong of ten. */
  readonly measure: 'ten' | 'alike'
  readonly cases: number
  readonly marks: ReadonlyMap<string, Mark>
  /** The best of the rules that hear nothing, when it does better than a coin. */
  readonly rule: { readonly id: Rule; readonly right: number } | null
}

const RULES = ['length', 'dullness'] as const
export type Rule = (typeof RULES)[number]

/** What the owner took comes first, as the benchmark holds it worth most; tests nobody foresaw come last. */
const ORDER = [
  'webber',
  'right-place',
  'planted-faults',
  'wrong-words',
  'people-votes',
  'people-sound',
  'people-music',
]
const placeOf = (test: string): number => {
  const place = ORDER.indexOf(test)
  return place < 0 ? ORDER.length : place
}

const Z = 1.96

/** Wilson's range of a share, on cases and never on takes: it keeps its width when every case came out alike. */
const wilson = (share: number, cases: number): { readonly low: number; readonly high: number } => {
  const square = (Z * Z) / cases
  const middle = (share + square / 2) / (1 + square)
  const half = (Z * Math.sqrt((share * (1 - share)) / cases + square / (4 * cases))) / (1 + square)
  return { low: middle - half, high: middle + half }
}

/** Every rated case has five takes, and chance orders five with a spread of 1 / sqrt(5 - 1). */
const SPREAD_OF_FIVE = 0.5

/** What chance leaves open round a mean correlation, on the scale of a share: 0.5 is chance. */
const ofRanks = ({ value }: Interval, cases: number) => {
  const half = (Z * SPREAD_OF_FIVE) / Math.sqrt(cases)
  return { low: (value - half + 1) / 2, high: (value + half + 1) / 2 }
}

const shareOf = (score: BenchScore, value: number): number =>
  score.measure === 'rank' ? (value + 1) / 2 : value

/** How well people said that it fits is nearer to what a judge is for than how good they found it. */
const measured = (score: BenchScore): Interval =>
  score.measure === 'rank' ? (score.fits ?? score.right) : score.right

const tens = (share: number): number => Math.round(Math.min(1, Math.max(0, share)) * 10)

/** The range is never narrower than what was measured, nor than what so few cases leave open. */
const markOf = (score: BenchScore): Mark => {
  const own = measured(score)
  const few = score.measure === 'rank' ? ofRanks(own, score.cases) : wilson(own.value, score.cases)
  const low = tens(Math.min(shareOf(score, own.low), few.low))
  const high = tens(Math.max(shareOf(score, own.high), few.high))
  const isWhole = score.unheard === 0
  return {
    low,
    high,
    sure: low <= 5 ? 'luck' : isWhole ? 'sure' : 'part',
    heard: score.cases,
    of: score.cases + score.unheard,
  }
}

const isRule = (mix: string): mix is Rule => RULES.some((rule) => rule === mix)

/** The scores of a whole suite where there are such, else those of its one set. */
const wholeOf = (scores: readonly BenchScore[]): readonly BenchScore[] => {
  const whole = scores.filter(({ set }) => set === null)
  return whole.length > 0 ? whole : scores
}

const testsOf = ({ scores }: BenchNumbers, subject: JudgeSubject): readonly BenchTest[] =>
  [
    ...Map.groupBy(
      scores.filter(({ task }) => task === subject),
      JudgeBenchmark.testOf,
    ),
  ]
    .map(([id, all]) => {
      const own = wholeOf(all)
      const rules = own
        .flatMap((one) =>
          one.by === 'rival' && isRule(one.mix)
            ? [{ id: one.mix, right: tens(shareOf(one, measured(one).value)) }]
            : [],
        )
        .toSorted((one, other) => other.right - one.right)
      const [rule] = rules
      return {
        id,
        measure: own[0]?.measure === 'rank' ? ('alike' as const) : ('ten' as const),
        cases: Math.max(...own.map((one) => one.cases + one.unheard)),
        marks: new Map(
          own
            .filter((one) => one.by !== 'rival' && one.mix === MIX[subject] && one.cases > 0)
            .map((one) => [one.by, markOf(one)]),
        ),
        rule: rule !== undefined && rule.right > 5 ? rule : null,
      }
    })
    .toSorted((one, other) => placeOf(one.id) - placeOf(other.id))

/** The judges of a subject that were run, the chosen one first. */
const judgesOf = (
  { judges }: BenchNumbers,
  subject: JudgeSubject,
  chosen: string | null,
): readonly BenchedJudge[] =>
  judges
    .filter(({ state, tasks }) => state !== 'dropped' && tasks.includes(subject))
    .toSorted((one, other) => Number(other.model === chosen) - Number(one.model === chosen))

export const BenchmarkReading = { testsOf, judgesOf } as const
