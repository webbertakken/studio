import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Unit } from './hearings.ts'
import { log } from './log.ts'
import { type BenchCase, briefKey, type Judge, type Matter } from './matter.ts'
import { askWorker } from './worker.ts'

/**
 * Whether a judge's words name a fault that is there, and invent none: takes spoiled in one known way, and the same
 * takes whole, each heard alone with notes. A person or an agent reads the words; nothing here marks them.
 */

const noted = z.object({
  model: z.string(),
  revision: z.string(),
  id: z.string(),
  task: z.enum(['sound', 'music']),
  fault: z.string(),
  /** Whether it is the spoiled take, or the same one whole. */
  isSpoiled: z.boolean(),
  heard: z.string().nullable(),
  change: z.string().nullable(),
})
export type Noted = z.infer<typeof noted>

/** One case of each fault, plain enough for anybody to hear, then a second of each, until there are `most`. */
export const spoiledCases = (cases: readonly BenchCase[], most: number): readonly BenchCase[] => {
  const plain = cases.filter(({ truth }) => truth.kind === 'pair' && truth.strength === 'anybody')
  const byFault = [
    ...Map.groupBy(plain, ({ truth }) =>
      truth.kind === 'pair' ? truth.fault : undefined,
    ).values(),
  ]
  const rounds = Math.max(0, ...byFault.map((some) => some.length))
  return Array.from({ length: rounds }, (_, round) => byFault.flatMap((some) => some[round] ?? []))
    .flat()
    .slice(0, most)
}

const fileOf = (folder: string, model: string) => join(folder, 'notes', `${model}.jsonl`)

export const readNotes = (
  folder: string,
  { model, revision }: Pick<Judge, 'model' | 'revision'>,
) => {
  const file = fileOf(folder, model)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => (line === '' ? [] : [noted.parse(JSON.parse(line))]))
    .filter((one) => one.revision === revision)
}

export const askNotes = async (
  folders: Parameters<typeof askWorker>[0],
  { asked }: Pick<Matter, 'asked'>,
  { judge, cases }: { readonly judge: Judge; readonly cases: readonly BenchCase[] },
): Promise<void> => {
  const known = new Set(
    readNotes(folders.folder, judge).map(({ id, isSpoiled }) => `${id}/${isSpoiled}`),
  )
  mkdirSync(join(folders.folder, 'notes'), { recursive: true })
  for (const { id, task, brief, takes, truth } of cases) {
    if (truth.kind !== 'pair') continue
    for (const isSpoiled of [true, false]) {
      const take = takes.find((one) => one.take === (isSpoiled ? truth.worse : truth.better))
      const key = briefKey(task, brief)
      const questions = asked.get(key)
      if (known.has(`${id}/${isSpoiled}`) || take === undefined || questions === undefined) continue
      const unit: Unit = { ...take, task, key, variant: 'plain' }
      const { takes: said } = await askWorker(folders, {
        judge,
        asked: questions,
        units: [unit],
        notes: 1,
      })
      const [one] = said
      const words = one === undefined || 'failed' in one ? { heard: null, change: null } : one
      const line: Noted = {
        model: judge.model,
        revision: judge.revision,
        id,
        task,
        fault: truth.fault ?? '',
        isSpoiled,
        heard: words.heard,
        change: words.change,
      }
      appendFileSync(fileOf(folders.folder, judge.model), `${JSON.stringify(line)}\n`)
      log(`${id} ${isSpoiled ? line.fault : 'whole'}: ${line.heard} | ${line.change}`)
    }
  }
}
