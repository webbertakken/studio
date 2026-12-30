import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

/**
 * The matter of a benchmark of judges (docs/specs/009-generation/audio-judges.md, "Benchmark"): a private folder with
 * cases whose truth is known, and the questions each brief asks, the same for every judge.
 */

const takeName = z.string().regex(/^[a-z]{1,2}$/)
const task = z.enum(['sound', 'music'])

export const truth = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('order'), groups: z.array(z.array(takeName)) }),
  z.strictObject({
    kind: z.literal('labels'),
    labels: z.record(takeName, z.union([z.literal(0), z.literal(1)])),
  }),
  z.strictObject({
    kind: z.literal('pair'),
    better: takeName,
    worse: takeName,
    fault: z.string().optional(),
    strength: z.enum(['careful', 'anybody']).optional(),
  }),
  z.strictObject({
    kind: z.literal('ratings'),
    raters: z.number(),
    scale: z.array(z.number()),
    ratings: z.record(
      takeName,
      z.object({ quality: z.number().nullish(), fit: z.number().nullish() }),
    ),
  }),
  z.strictObject({ kind: z.literal('held-out') }),
])

const benchCase = z.object({
  id: z.string(),
  task,
  suite: z.enum(['webber', 'right-place', 'planted-faults', 'wrong-words', 'people']),
  set: z.string(),
  brief: z.string(),
  takes: z.array(
    z.object({
      take: takeName,
      file: z.string(),
      seconds: z.number(),
      sha256: z.string(),
      brief: z.string().optional(),
    }),
  ),
  truth,
  sure: z.enum(['webber', 'made', 'people', 'inferred']),
})
export type BenchCase = z.infer<typeof benchCase>
export type Truth = BenchCase['truth']

const asked = z.strictObject({
  key: z.string(),
  task,
  brief: z.string(),
  questions: z.array(
    z.strictObject({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) }),
  ),
  captions: z.array(z.string()),
})
export type Asked = z.infer<typeof asked>

const judge = z.strictObject({
  /** The model's id in the worker's catalogue. */
  model: z.string(),
  pipeline: z.string(),
  /** The commit of the weights. */
  revision: z.string(),
  tasks: z.array(task),
})
export type Judge = z.infer<typeof judge>

const baselines = z.object({
  files: z.record(z.string(), z.object({ centroid: z.number() })),
})

const linesOf = <Line>(file: string, line: z.ZodType<Line>): readonly Line[] =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => line.parse(JSON.parse(text)))

/** The key under which a brief's questions stand. */
export const briefKey = (of: BenchCase['task'], brief: string): string =>
  createHash('sha256').update(`${of}\n${brief}`).digest('hex').slice(0, 16)

/** One of this many cases is kept aside, by its id alone: the way of asking is chosen on those, and nothing is told of them. */
const ASIDE = 5
const drawnOf = (text: string): number =>
  Number.parseInt(createHash('sha256').update(text).digest('hex').slice(0, 8), 16)
export const isAside = ({ id }: Pick<BenchCase, 'id'>): boolean => drawnOf(id) % ASIDE === 0

/** Whether a case is in a sample of one in `every`; drawn apart from which are kept aside. */
export const isInSample = ({ id }: Pick<BenchCase, 'id'>, every: number): boolean =>
  drawnOf(`sample ${id}`) % every === 0

export type Matter = {
  readonly cases: readonly BenchCase[]
  readonly asked: ReadonlyMap<string, Asked>
  readonly judges: readonly Judge[]
  /** The centre of each file's spectrum in hertz. */
  readonly centroids: ReadonlyMap<string, number>
}

export const readMatter = (folder: string): Matter => {
  const judges = join(folder, 'judges.json')
  const { files } = baselines.parse(
    JSON.parse(readFileSync(join(folder, 'baselines.json'), 'utf8')),
  )
  return {
    cases: linesOf(join(folder, 'cases.jsonl'), benchCase),
    centroids: new Map(Object.entries(files).map(([file, { centroid }]) => [file, centroid])),
    asked: new Map(linesOf(join(folder, 'questions.jsonl'), asked).map((one) => [one.key, one])),
    judges: existsSync(judges)
      ? z.array(judge).parse(JSON.parse(readFileSync(judges, 'utf8')))
      : [],
  }
}
