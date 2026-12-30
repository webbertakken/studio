/**
 * The benchmark of the judges (docs/specs/009-generation/audio-judges.md, "Benchmark"): has a worker's judges hear the
 * cases of a private folder, keeps every raw answer there, and measures how often each was right.
 *
 *   yarn judge-bench ask --folder <bench> --worker <the worker's config folder> --judge <model> --task sound|music
 *                        [--minutes 9] [--part aside|told|all] [--suite webber,wrong-words] [--sample 3] [--variant plain]
 *                        [--most <takes>]
 *   yarn judge-bench notes --folder <bench> --worker <folder> --judge <model> --task sound|music [--most 10]
 *   yarn judge-bench score --folder <bench> [--part told] [--suite webber]
 *   yarn judge-bench results --folder <bench>
 *
 * `--sample 3` takes one case in three, the same ones each time.
 * `ask` starts no request it may not end within its minutes, and goes on where it stopped: a take that was heard is
 * never heard again. It ends with 0 when nothing is left to hear, with 10 when there is.
 */
import { parseArgs } from 'node:util'
import { Answers } from './answers.ts'
import { hearingsOf, unitsOf, type Unit, type Variant, VARIANTS } from './hearings.ts'
import { log } from './log.ts'
import {
  type BenchCase,
  isAside,
  isInSample,
  type Judge,
  type Matter,
  readMatter,
} from './matter.ts'
import { askNotes, spoiledCases } from './notes.ts'
import { report } from './report.ts'
import { writeResults } from './results.ts'
import { askWorker } from './worker.ts'

const MORE_TO_HEAR = 10
/** Until a request has been timed: what a take, and a second of sound, take a judge. */
const FIRST_GUESS = { take: 1.5, sound: 0.05 }
/** So many spoiled takes are described, and the same ones whole. */
const SPOILED = 10
/** A request may take this much longer than the ones before it. */
const SLACK = 1.5

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    folder: { type: 'string' },
    worker: { type: 'string' },
    judge: { type: 'string' },
    task: { type: 'string' },
    minutes: { type: 'string', default: '9' },
    part: { type: 'string', default: 'all' },
    variant: { type: 'string', default: 'plain' },
    suite: { type: 'string' },
    sample: { type: 'string', default: '1' },
    most: { type: 'string' },
  },
})

const given = (name: 'folder' | 'worker' | 'judge' | 'task'): string => {
  const value = values[name]
  if (value === undefined) throw new Error(`--${name} is missing`)
  return value
}

const inPart = (part: string) => (one: BenchCase) =>
  (values.suite === undefined || values.suite.split(',').includes(one.suite)) &&
  isInSample(one, Number(values.sample)) &&
  (part === 'all' || (part === 'aside') === isAside(one))

const variantOf = (name: string): Variant => {
  const variant = VARIANTS.find((one) => one === name)
  if (variant === undefined) throw new Error(`--variant is one of ${VARIANTS.join(', ')}`)
  return variant
}

const soundOf = (units: readonly Unit[]) => units.reduce((sum, { seconds }) => sum + seconds, 0)

const judgeOf = ({ judges }: Matter): Judge => {
  const judge = judges.find(({ model }) => model === given('judge'))
  if (judge === undefined) throw new Error(`judges.json knows no ${given('judge')}`)
  return judge
}

const ask = async (folder: string, matter: Matter): Promise<number> => {
  const judge = judgeOf(matter)
  const ends = Date.now() + Number(values.minutes) * 60_000
  const units = unitsOf(
    matter.cases.filter((one) => one.task === given('task')).filter(inPart(values.part)),
    variantOf(values.variant),
  ).slice(0, values.most === undefined ? undefined : Number(values.most))
  const hearings = hearingsOf(units, Answers.idsOf(Answers.read(folder, judge)))
  log(`${judge.model}: ${hearings.flat().length} of ${units.length} takes to hear`)
  // How much slower than the guess this judge is, going by the requests so far.
  let pace = 1
  for (const [index, hearing] of hearings.entries()) {
    const guess = hearing.length * FIRST_GUESS.take + soundOf(hearing) * FIRST_GUESS.sound
    if (index > 0 && Date.now() + guess * pace * SLACK * 1000 > ends) {
      log(`${hearings.slice(index).flat().length} takes are left for another time`)
      return MORE_TO_HEAR
    }
    const asked = matter.asked.get(hearing[0]?.key ?? '')
    if (asked === undefined) throw new Error(`questions.jsonl asks nothing for ${hearing[0]?.key}`)
    const started = Date.now()
    const result = await askWorker(
      { folder, workerFolder: given('worker') },
      { judge, asked, units: hearing },
    )
    Answers.add(folder, Answers.of(judge, hearing, result, new Date()))
    const took = (Date.now() - started) / 1000
    if (index > 0) pace = Math.max(0.2, 0.7 * pace + 0.3 * (took / guess))
    log(`${index + 1}/${hearings.length} ${hearing.length} takes in ${took.toFixed(1)} s`)
  }
  return 0
}

const folder = given('folder')
const matter = readMatter(folder)
switch (positionals[0]) {
  case 'ask':
    process.exitCode = await ask(folder, matter)
    break
  case 'notes': {
    const judge = judgeOf(matter)
    const cases = spoiledCases(
      matter.cases.filter((one) => one.task === given('task')),
      Number(values.most ?? SPOILED),
    )
    await askNotes({ folder, workerFolder: given('worker') }, matter, { judge, cases })
    break
  }
  case 'score':
    report(folder, { ...matter, cases: matter.cases.filter(inPart(values.part)) })
    break
  case 'results': {
    const { scores, cases } = writeResults(folder)
    log(`results.json: ${scores.length} scores of ${cases.length} cases`)
    break
  }
  default:
    throw new Error('say ask, notes, score or results')
}
