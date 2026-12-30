import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { type Unit, unitId, VARIANTS } from './hearings.ts'
import { log } from './log.ts'
import type { Judge } from './matter.ts'

/**
 * What the judges said, whole and as they said it: one line a take in `answers/<model>.jsonl`, with the commit of the
 * model that said it. A line is only ever added, so a run that is cut off goes on where it stopped.
 */

const probabilities = z.record(z.string(), z.number())

/** A take as it was said, whole: what the contract holds besides is kept (docs/specs/009-generation/audio-judges.md). */
const wholeTake = z.looseObject({
  id: z.string(),
  answers: probabilities,
  likeness: z.number().nullable(),
  production: z.number(),
  enjoyment: z.number(),
  print: z.string(),
  heard: z.string().nullable(),
  change: z.string().nullable(),
  measured: z.looseObject({ seconds: z.number(), loudness: z.number() }),
})
export type WholeTake = z.infer<typeof wholeTake>
const failedTake = z.strictObject({ id: z.string(), failed: z.string() })

export const wholeResult = z.object({
  judge: z.string(),
  silence: probabilities,
  takes: z.array(z.union([failedTake, wholeTake])),
  seconds: z.number(),
})
export type WholeResult = z.infer<typeof wholeResult>

const answerLine = z.object({
  model: z.string(),
  revision: z.string(),
  key: z.string(),
  sha256: z.string(),
  variant: z.enum(VARIANTS),
  said: z.union([failedTake, wholeTake]),
  silence: probabilities,
  /** What the whole request took, and how many takes and seconds of sound were in it. */
  request: z.object({ seconds: z.number(), takes: z.number(), sound: z.number() }),
  at: z.string(),
})
export type Answer = z.infer<typeof answerLine>

const fileOf = (folder: string, model: string) => join(folder, 'answers', `${model}.jsonl`)

const read = (
  folder: string,
  { model, revision }: Pick<Judge, 'model' | 'revision'>,
): readonly Answer[] => {
  const file = fileOf(folder, model)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      if (line === '') return []
      // A line that was cut off in the middle was never finished: its take is heard again.
      try {
        return [answerLine.parse(JSON.parse(line))]
      } catch {
        log(`${file}: a line is cut off; its take is heard again`)
        return []
      }
    })
    .filter((one) => one.revision === revision)
}

const add = (folder: string, answers: readonly Answer[]): void => {
  const [first] = answers
  if (first === undefined) return
  mkdirSync(join(folder, 'answers'), { recursive: true })
  const text = answers.map((answer) => `${JSON.stringify(answer)}\n`).join('')
  appendFileSync(fileOf(folder, first.model), text)
}

export const Answers = {
  read,
  add,
  idsOf: (answers: readonly Answer[]): ReadonlySet<string> => new Set(answers.map(unitId)),
  of: (judge: Judge, units: readonly Unit[], result: WholeResult, at: Date): readonly Answer[] => {
    const said = new Map(result.takes.map((take) => [take.id, take]))
    const sound = units.reduce((sum, { seconds }) => sum + seconds, 0)
    return units.map(({ key, sha256, variant }, index) => ({
      model: judge.model,
      revision: judge.revision,
      key,
      sha256,
      variant,
      said: said.get(`t${index}`) ?? { id: `t${index}`, failed: 'the judge said nothing of it' },
      silence: result.silence,
      request: { seconds: result.seconds, takes: units.length, sound },
      at: at.toISOString(),
    }))
  },
} as const
