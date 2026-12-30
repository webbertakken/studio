import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { type BenchCase, isAside, type Matter, readMatter } from './matter.ts'
import { heardBy, partsOfCase, resultOf, setsOf } from './report.ts'
import { MIXES, outcomeOf, scoresOf } from './scoring.ts'

/**
 * `results.json`: what the benchmark found, for the studio's page. The numbers are worked out here; what a person or an
 * agent has to say of them (licences, memory, the choice) stands in `findings.json` beside the matter.
 */

const task = z.enum(['sound', 'music'])
const interval = z.strictObject({ value: z.number(), low: z.number(), high: z.number() })

const licence = z.strictObject({
  of: z.string(),
  name: z.string(),
  /** The sentence that allows commercial use, or names the licence that does. */
  quote: z.string(),
  source: z.url(),
})

const timing = z.strictObject({
  task,
  takes: z.number(),
  /** Seconds of sound in all of them. */
  sound: z.number(),
  seconds: z.number(),
})

const findings = z.strictObject({
  judges: z.array(
    z.strictObject({
      model: z.string(),
      label: z.string(),
      licences: z.array(licence),
      memoryGib: z.strictObject({ peak: z.number(), budget: z.number() }).nullable(),
      /** `default` for a role, `heard` in full, on a `sample`, still `waiting`, or `dropped` before it was run. */
      state: z.enum(['default', 'heard', 'sample', 'waiting', 'dropped']),
      downloadGb: z.number().nullable(),
      loadSeconds: z.number().nullable(),
      timings: z.array(timing),
      /** Why it was not run, or what to keep in mind. */
      note: z.string().nullable(),
    }),
  ),
  choices: z.array(
    z.strictObject({
      role: z.enum(['judge_sound', 'judge_music']),
      model: z.string(),
      why: z.string(),
      /** What the choice rests on, and what it cannot rest on. */
      sure: z.string(),
    }),
  ),
  limits: z.array(z.string()),
  /** What is not measured yet; empty once the benchmark is done. */
  gaps: z.array(z.string()),
})

const score = z.strictObject({
  /** A judge's model, or `rival` for what hears no words. */
  by: z.string(),
  /** How it was weighed: a name of `mixes`. */
  mix: z.string(),
  task,
  suite: z.string(),
  /** One set of the suite; null for the whole suite. */
  set: z.string().nullable(),
  cases: z.number(),
  unheard: z.number(),
  /** `pairs`: the share of pairs in the right order, 0.5 by chance. `rank`: Spearman's correlation, 0 by chance. */
  measure: z.enum(['pairs', 'rank']),
  right: interval,
  /** For ratings: against how well people said it fits. */
  fits: interval.nullable(),
  /** How often the one he took stood first. */
  first: z
    .strictObject({ hits: z.number(), chance: z.number(), upper: z.number(), of: z.number() })
    .nullable(),
})

export const resultsSchema = z.strictObject({
  version: z.literal(1),
  matter: z.strictObject({ sha256: z.string(), cases: z.number(), takes: z.number() }),
  judges: z.array(
    findings.shape.judges.element.extend({ revision: z.string().nullable(), tasks: z.array(task) }),
  ),
  choices: findings.shape.choices,
  limits: findings.shape.limits,
  gaps: findings.shape.gaps,
  mixes: z.record(z.string(), z.record(z.string(), z.number())),
  /** On the cases that were not kept aside to choose the way of asking and the weights on. */
  scores: z.array(score),
  /** Each case with the score every judge gave each take, in the order of its takes, weighed by the sum of its task. */
  cases: z.array(
    z.strictObject({
      id: z.string(),
      task,
      suite: z.string(),
      set: z.string(),
      sure: z.string(),
      brief: z.string(),
      isAside: z.boolean(),
      takes: z.array(z.strictObject({ take: z.string(), file: z.string(), seconds: z.number() })),
      said: z.array(
        z.strictObject({
          by: z.string(),
          scores: z.array(z.number()),
          right: z.number().nullable(),
        }),
      ),
    }),
  ),
})
export type Results = z.infer<typeof resultsSchema>

/** The mixes that hold nothing a judge said of the questions: they stand once, not once a judge. */
const RIVALS = ['dullness', 'likeness', 'cosine', 'enjoyment', 'production', 'length'] as const
const isRival = (mix: string): boolean => RIVALS.some((rival) => rival === mix)

const rounded = <Value>(value: Value): Value =>
  z
    .custom<Value>()
    .parse(
      JSON.parse(
        JSON.stringify(value, (_, one: unknown) =>
          typeof one === 'number' ? Math.round(one * 10_000) / 10_000 : one,
        ),
      ),
    )

const groupsOf = (cases: readonly BenchCase[]) => {
  const sets = setsOf(cases).map((some) => ({ set: some[0]?.set ?? null, some }))
  const suites = [...Map.groupBy(sets, ({ some }) => some[0]?.suite).values()]
    // Ratings and votes are measured differently, so the people's sets are never put together.
    .filter((some) => some.length > 1 && some[0]?.some[0]?.suite !== 'people')
    .map((some) => ({ set: null, some: some.flatMap((one) => one.some) }))
  return [...suites, ...sets]
}

export const resultsOf = (
  folder: string,
  matter: Matter,
  found: z.infer<typeof findings>,
): Results => {
  const judges = matter.judges.map((judge) => ({ judge, heard: heardBy(folder, judge) }))
  const scores = (['sound', 'music'] as const).flatMap((of) => {
    const heardOf = judges.filter(({ judge, heard }) => judge.tasks.includes(of) && heard.size > 0)
    return groupsOf(matter.cases.filter((one) => one.task === of && !isAside(one))).flatMap(
      ({ set, some }) =>
        heardOf.flatMap(({ judge, heard }, index) =>
          Object.entries(MIXES).flatMap(([mix, weights]) => {
            if (isRival(mix) && index > 0) return []
            const { right, fits, first, cases, unheard } = resultOf(matter, heard, some, weights)
            const [example] = some
            if (right === null || example === undefined) return []
            return [
              {
                by: isRival(mix) ? 'rival' : judge.model,
                mix,
                task: of,
                suite: example.suite,
                set,
                cases,
                unheard,
                measure: example.truth.kind === 'ratings' ? ('rank' as const) : ('pairs' as const),
                right,
                fits,
                first,
              },
            ]
          }),
        ),
    )
  })
  const cases = matter.cases.map((one) => ({
    id: one.id,
    task: one.task,
    suite: one.suite,
    set: one.set,
    sure: one.sure,
    brief: one.brief,
    isAside: isAside(one),
    takes: one.takes.map(({ take, file, seconds }) => ({ take, file, seconds })),
    said: judges.flatMap(({ judge, heard }) => {
      const parts = judge.tasks.includes(one.task) ? partsOfCase(matter, heard, one) : null
      if (parts === null) return []
      const given = scoresOf(parts, one.task === 'sound' ? MIXES.sum : MIXES['sum of songs'])
      return [
        { by: judge.model, scores: [...given], right: outcomeOf(one, one.truth, given).right },
      ]
    }),
  }))
  return resultsSchema.parse(
    rounded({
      version: 1,
      matter: {
        sha256: createHash('sha256')
          .update(readFileSync(join(folder, 'cases.jsonl')))
          .digest('hex'),
        cases: matter.cases.length,
        takes: new Set(matter.cases.flatMap(({ takes }) => takes.map(({ file }) => file))).size,
      },
      judges: found.judges.map((judge) => {
        const run = matter.judges.find(({ model }) => model === judge.model)
        return { ...judge, revision: run?.revision ?? null, tasks: run?.tasks ?? [] }
      }),
      choices: found.choices,
      limits: found.limits,
      gaps: found.gaps,
      mixes: MIXES,
      scores,
      cases,
    }),
  )
}

export const writeResults = (folder: string): Results => {
  const file = join(folder, 'findings.json')
  if (!existsSync(file)) throw new Error(`${file} is missing: licences, memory and the choice`)
  const found = findings.parse(JSON.parse(readFileSync(file, 'utf8')))
  const results = resultsOf(folder, readMatter(folder), found)
  writeFileSync(join(folder, 'results.json'), `${JSON.stringify(results)}\n`)
  const schema = z.toJSONSchema(resultsSchema)
  writeFileSync(join(folder, 'results.schema.json'), `${JSON.stringify(schema, null, 2)}\n`)
  return results
}
