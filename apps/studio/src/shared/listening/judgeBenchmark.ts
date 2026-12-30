import { z } from 'zod'
import { JUDGE_SUBJECTS } from '../types/audioJudge'

/**
 * What a benchmark of the judges found (docs/specs/009-generation/audio-judges.md, "Benchmark"), as the one who ran it
 * writes `results.json`. What a member may read, the numbers, is told apart from the cases, which are the owner's.
 */

const subject = z.enum(JUDGE_SUBJECTS)
const interval = z.object({ value: z.number(), low: z.number(), high: z.number() })
export type Interval = z.infer<typeof interval>

const licence = z.object({
  of: z.string(),
  name: z.string(),
  source: z.url({ protocol: /^https$/ }),
})

const benchedJudge = z.object({
  /** The model's id in the registry. */
  model: z.string(),
  label: z.string(),
  licences: z.array(licence),
  /** Gibibytes: `peak` for its own work, `free` what the card must have free in all. */
  memoryGib: z.object({ peak: z.number(), free: z.number().nullish() }).nullable(),
  /** `default` for a role, `heard` in full, on a `sample`, still `waiting`, or `dropped` before it was run. */
  state: z.enum(['default', 'heard', 'sample', 'waiting', 'dropped']),
  /** From nothing to its first take. */
  loadSeconds: z.number().nullish(),
  timings: z.array(z.object({ task: subject, takes: z.number(), seconds: z.number() })),
  note: z.string().nullable(),
  tasks: z.array(subject),
  /** The mix its number and its cases are told by, for each task: the one that suits it best. */
  weighedBy: z.partialRecord(subject, z.string()),
})
export type BenchedJudge = z.infer<typeof benchedJudge>

const benchScore = z.object({
  /** A judge's model, or `rival` for a rule that hears no words. */
  by: z.string(),
  /** How it was weighed. */
  mix: z.string(),
  task: subject,
  suite: z.string(),
  /** One set of the suite; null for all of it. */
  set: z.string().nullable(),
  cases: z.number(),
  unheard: z.number(),
  /** `pairs`: the share of pairs in the right order, 0.5 by chance. `rank`: Spearman's correlation, 0 by chance. */
  measure: z.enum(['pairs', 'rank']),
  right: interval,
  /** For ratings: against how well people said that it fits. */
  fits: interval.nullable(),
})
export type BenchScore = z.infer<typeof benchScore>

const truth = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('order'), groups: z.array(z.array(z.string())) }),
  z.object({
    kind: z.literal('labels'),
    labels: z.record(z.string(), z.union([z.literal(0), z.literal(1)])),
  }),
  z.object({
    kind: z.literal('pair'),
    better: z.string(),
    worse: z.string(),
    fault: z.string().optional(),
  }),
  z.object({
    kind: z.literal('ratings'),
    ratings: z.record(z.string(), z.object({ fit: z.number().nullish() })),
  }),
  z.object({ kind: z.literal('held-out') }),
])
export type BenchTruth = z.infer<typeof truth>

/** A take's file: its bytes' SHA-256. */
export const BENCH_FILE = /^[0-9a-f]{64}\.(?:flac|wav|mp3)$/

const benchCase = z.object({
  id: z.string(),
  task: subject,
  suite: z.string(),
  set: z.string(),
  sure: z.string(),
  brief: z.string(),
  /** Kept aside to choose the way of asking on: no score tells of it. */
  isAside: z.boolean(),
  truth,
  takes: z.array(
    z.object({
      take: z.string(),
      file: z
        .string()
        .transform((path) => path.replace(/^audio\//, ''))
        .pipe(z.string().regex(BENCH_FILE)),
      seconds: z.number(),
      /** The key of the brief this take was heard with. */
      brief: z.string(),
    }),
  ),
  said: z.array(
    z.object({
      by: z.string(),
      /** In the order of the takes, as the answers are. */
      scores: z.array(z.number()),
      answers: z.array(z.record(z.string(), z.number())),
      right: z.number().nullable(),
    }),
  ),
})
export type BenchCase = z.infer<typeof benchCase>

const benchBrief = z.object({
  brief: z.string(),
  questions: z.array(z.object({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) })),
})
export type BenchBrief = z.infer<typeof benchBrief>

const numbers = z.object({
  version: z.literal(1),
  judges: z.array(benchedJudge),
  choices: z.array(
    z.object({
      role: z.enum(['judge_sound', 'judge_music']),
      model: z.string(),
      /** One sentence. */
      why: z.string(),
    }),
  ),
  limits: z.array(z.string()),
  /** What is not measured yet. */
  gaps: z.array(z.string()),
  scores: z.array(benchScore),
})
export type BenchNumbers = z.infer<typeof numbers>

export const judgeBenchmark = numbers.extend({
  briefs: z.record(z.string(), benchBrief),
  cases: z.array(benchCase),
})
export type JudgeBenchmark = z.infer<typeof judgeBenchmark>

/** What a member reads; null while nothing was pushed. */
export const benchmarkView = z.object({
  numbers: numbers.nullable(),
  /** Whether whoever asks may open its cases. */
  opensCases: z.boolean(),
})
export type BenchmarkView = z.infer<typeof benchmarkView>

/** The cases of one test, with the briefs they name. */
export const benchCases = z.object({
  briefs: z.record(z.string(), benchBrief),
  cases: z.array(benchCase),
})
export type BenchCases = z.infer<typeof benchCases>

/** What people rated and what they voted for are measured differently, so each of their sets is a test of its own. */
const testOf = ({ suite, set }: { readonly suite: string; readonly set: string | null }): string =>
  suite === 'people' ? (set ?? suite) : suite

/** The cases a score tells of, by the name of their test: "sound-right-place". */
const casesByTest = ({ cases, briefs }: JudgeBenchmark): ReadonlyMap<string, BenchCases> => {
  const told = cases.filter(
    (one) => !one.isAside && one.sure !== 'inferred' && one.truth.kind !== 'held-out',
  )
  return new Map(
    [...Map.groupBy(told, (one) => `${one.task}-${testOf(one)}`)].map(([test, own]) => {
      const named = new Set(own.flatMap((one) => one.takes.map(({ brief }) => brief)))
      return [
        test,
        {
          cases: own,
          briefs: Object.fromEntries(Object.entries(briefs).filter(([key]) => named.has(key))),
        },
      ]
    }),
  )
}

const filesOf = ({ cases }: Pick<JudgeBenchmark, 'cases'>): readonly string[] => [
  ...new Set(cases.flatMap(({ takes }) => takes.map(({ file }) => file))),
]

export const JudgeBenchmark = { testOf, casesByTest, filesOf } as const
