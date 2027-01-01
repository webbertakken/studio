import { z } from 'zod'
import { BENCH_ID_PATTERN, BENCH_MODES, type BenchMode } from '../types/bench'

/**
 * What a benchmark of picture models holds (docs/specs/009-generation/picture-benchmark.md): cases, models, results and
 * recommendations, as the one who runs it brings them in, and as a page reads them.
 */

/** A picture is named by its bytes, so what a name shows never changes. */
export const BENCH_PICTURE = /^[a-f0-9]{64}\.webp$/

const id = z.string().regex(BENCH_ID_PATTERN)
const mode = z.enum(BENCH_MODES)
const picture = z.string().regex(BENCH_PICTURE)
const words = (most: number) => z.string().trim().min(1).max(most)
const share = z.number().min(0).max(1)
const cost = z.number().min(0).nullable()

const box = z.object({
  id,
  box: z
    .object({ left: share, top: share, right: share, bottom: share })
    .refine(({ left, top, right, bottom }) => left < right && top < bottom, 'The box is empty'),
  /** What a model is told for this box. */
  instruction: words(500),
  /** What should be seen afterwards. */
  expect: words(500),
})
export type BenchBox = z.infer<typeof box>

const benchCase = z
  .object({
    id,
    /** Results of two versions are never compared; the newest one is shown. */
    version: z.string().regex(/^v[1-9]\d{0,3}$/),
    mode,
    tier: z.enum(['easy', 'medium', 'hard']),
    baseKind: z.enum(['photo', 'generated']),
    title: words(120),
    /** Where the case came from. */
    source: words(200),
    width: z.int().min(64),
    height: z.int().min(64),
    boxes: z.array(box).max(3),
    prompt: words(4000).nullable(),
    promptSource: z
      .object({ url: z.url({ protocol: /^https$/ }).max(510), author: words(120).nullable() })
      .nullable(),
    sortOrder: z.number(),
    original: picture.nullable(),
  })
  .refine(
    (one) =>
      one.mode === 'generate'
        ? one.prompt !== null && one.boxes.length === 0 && one.original === null
        : one.prompt === null &&
          one.promptSource === null &&
          one.boxes.length > 0 &&
          one.original !== null,
    'A case to generate has a prompt alone; any other has an original and one to three boxes',
  )
export type BenchCase = z.infer<typeof benchCase>

const benchModel = z.object({
  id,
  label: words(80),
  provider: words(80),
  route: z.enum(['local', 'hosted', 'aggregator']),
  modes: z.array(mode).min(1),
  licence: words(120),
  usage: z.enum(['production', 'research-only']),
  availability: z.enum(['ready', 'needs-key', 'needs-setup', 'unavailable']),
  /** Of one picture, in US dollars. */
  priceUsd: cost,
  /** What is missing, what the price rests on, a caveat. */
  note: z.string().max(500),
  /** How much it changes when asked to change nothing, in levels of 0 to 255, and the least that counts as a change. */
  noiseFloor: z
    .object({
      p50: z.number(),
      p99: z.number(),
      threshold: z.number(),
      controls: z.number().min(1),
    })
    .nullable(),
  sortOrder: z.number(),
})
export type BenchModel = z.infer<typeof benchModel>

const editMetrics = z.object({
  kind: z.literal('edit'),
  boxes: z.array(
    z.object({
      boxId: id,
      /** `ok`, or what is wrong with the change: `missing`, `tooSmall`, `spread` and so on. */
      verdict: words(40),
      placed: z.boolean(),
      changeStrength: z.number(),
      coverage: z.number(),
      iou: z.number(),
    }),
  ),
  /** Share of the picture outside every box that changed; what ships leaves it out. */
  leakage: share,
  /** Share outside the boxes that changed so much that the frame itself moved. */
  drift: share,
  textureTell: z.number().nullable(),
})
export type EditMetrics = z.infer<typeof editMetrics>

const generateMetrics = z.object({
  kind: z.literal('generate'),
  width: z.int().min(1),
  height: z.int().min(1),
  /** Share of the picture that is edges: how much there is to see. */
  clutter: share,
  elementCount: z.int().min(0).nullable(),
  artefacts: z.array(words(80)),
})
export type GenerateMetrics = z.infer<typeof generateMetrics>

const metrics = z.discriminatedUnion('kind', [editMetrics, generateMetrics])
export type BenchMetrics = z.infer<typeof metrics>

const verdict = z.enum(['pass', 'fail'])
export type BenchVerdict = z.infer<typeof verdict>

const benchResult = z
  .object({
    caseId: id,
    modelId: id,
    status: z.enum(['ok', 'failed']),
    error: z.string().max(20_000).nullable(),
    metrics: metrics.nullable(),
    /** Of the picture whose colours were matched, when one was made. */
    matchedMetrics: editMetrics.nullable(),
    costUsd: cost,
    seconds: z.number().min(0).nullable(),
    /** Seed, prompt, engine: what it takes to run it again. */
    runInfo: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    pictures: z.object({
      /** All that the model returned. */
      raw: picture.nullable(),
      /** What would ship: the changes within the boxes, on the untouched original. */
      composite: picture.nullable(),
      /** The same, with its colours fitted to the original. */
      matched: picture.nullable(),
    }),
    agent: z.object({ verdict, reason: z.string().max(500).nullable() }).nullable(),
    /** When it ran. What a person said of a result is of this run alone. */
    runAt: z.iso.datetime(),
  })
  .refine(
    ({ status, pictures }) => (status === 'ok') === (pictures.raw !== null),
    'A result that is ok has its picture, and a failed one has none',
  )
  .refine(
    ({ status, error }) => (status === 'failed') === (error !== null),
    'A failed result says why',
  )
  .refine(
    ({ pictures, matchedMetrics }) => (pictures.matched === null) === (matchedMetrics === null),
    'A picture with matched colours and its measures come together',
  )
export type BenchResult = z.infer<typeof benchResult>

const benchDecision = z.object({
  mode,
  modelId: id,
  reasoning: words(8000),
  decidedAt: z.iso.datetime(),
})
export type BenchDecision = z.infer<typeof benchDecision>

/** What is brought in at once: any part, each row taking the place of the one with its name. */
export const benchPush = z.object({
  cases: z.array(benchCase).max(500).default([]),
  models: z.array(benchModel).max(500).default([]),
  results: z.array(benchResult).max(2000).default([]),
  decisions: z.array(benchDecision).max(BENCH_MODES.length).default([]),
})
export type BenchPush = z.infer<typeof benchPush>

/** What the studio holds already, as far as a push leans on it. */
export type BenchKnown = {
  readonly modeOfCase: ReadonlyMap<string, BenchMode>
  readonly models: ReadonlyMap<string, Pick<BenchModel, 'modes' | 'usage'>>
}

const picturesOf = ({ cases, results }: BenchPush): readonly string[] => [
  ...new Set(
    [
      ...cases.map(({ original }) => original),
      ...results.flatMap((one) => Object.values(one.pictures)),
    ].filter((file) => file !== null),
  ),
]

const resultRefusal = (one: BenchResult, { modeOfCase, models }: BenchKnown): string | null => {
  const named = `${one.caseId} by ${one.modelId}`
  const ofCase = modeOfCase.get(one.caseId)
  const model = models.get(one.modelId)
  if (ofCase === undefined) return `${named}: no such case`
  if (model === undefined) return `${named}: no such model`
  if (!model.modes.includes(ofCase)) return `${named}: the model does not take ${ofCase}`
  const kind = ofCase === 'generate' ? 'generate' : 'edit'
  if (one.metrics !== null && one.metrics.kind !== kind)
    return `${named}: its measures are not of ${ofCase}`
  return null
}

const decisionRefusal = (one: BenchDecision, { models }: BenchKnown): string | null => {
  const model = models.get(one.modelId)
  if (model === undefined) return `${one.mode}: no such model as ${one.modelId}`
  if (!model.modes.includes(one.mode)) return `${one.modelId} does not take ${one.mode}`
  if (model.usage === 'research-only')
    return `${one.modelId} is for research only, so it cannot be recommended`
  return null
}

/** Why a push does not fit what it leans on, or null when it does. */
const refusalOf = (push: BenchPush, known: BenchKnown): string | null => {
  const whole: BenchKnown = {
    modeOfCase: new Map([
      ...known.modeOfCase,
      ...push.cases.map((one) => [one.id, one.mode] as const),
    ]),
    models: new Map([...known.models, ...push.models.map((one) => [one.id, one] as const)]),
  }
  const refusals = [
    ...push.results.map((one) => resultRefusal(one, whole)),
    ...push.decisions.map((one) => decisionRefusal(one, whole)),
  ]
  return refusals.find((one) => one !== null) ?? null
}

export const BenchPush = { picturesOf, refusalOf } as const

const standing = z.object({
  run: z.number(),
  passed: z.number(),
  /** Passed by the measures alone. */
  measured: z.number(),
  /** The same with matched colours; null where no result has them. */
  measuredMatched: z.number().nullable(),
  failedRuns: z.number(),
  /** Changed more outside the boxes than what ships would keep. */
  composited: z.number(),
  drifted: z.number(),
  disagreements: z.number(),
  costPerPassUsd: z.number().nullable(),
  meanSeconds: z.number().nullable(),
})
export type Standing = z.infer<typeof standing>

const said = z.object({ verdict: verdict.nullable(), note: z.string().nullable() })
export type OwnerSaid = z.infer<typeof said>

/** What the owner says of one run: a later one has to be looked at anew. */
export const ownerSays = z.object({
  runAt: z.iso.datetime(),
  verdict: verdict.nullable(),
  note: words(500).nullable(),
})
export type OwnerSays = z.infer<typeof ownerSays>

const comparedModel = benchModel.extend({ standing })
export type ComparedModel = z.infer<typeof comparedModel>

const shownResult = benchResult.safeExtend({ owner: said })
export type ShownResult = z.infer<typeof shownResult>

const comparedCase = benchCase.safeExtend({
  /** By model: those of the two compared that ran it. */
  results: z.record(z.string(), shownResult),
})
export type ComparedCase = z.infer<typeof comparedCase>

/** One mode as its page shows it: how each model stands, and two of them case by case. */
export const comparison = z.object({
  mode,
  caseCount: z.number(),
  models: z.array(comparedModel),
  /** The model that does this work in the studio now. */
  chosen: z.object({ modelId: z.string(), since: z.string() }).nullable(),
  /** The reasoning names cases, so only who may open them reads it. */
  recommended: z
    .object({ modelId: z.string(), decidedAt: z.string(), reasoning: z.string().nullable() })
    .nullable(),
  pair: z.object({ reference: z.string().nullable(), other: z.string().nullable() }),
  /** Null for who may not open the cases. */
  cases: z.array(comparedCase).nullable(),
})
export type Comparison = z.infer<typeof comparison>
