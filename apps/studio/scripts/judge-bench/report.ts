import { type Answer, Answers } from './answers.ts'
import { unitId, type Variant } from './hearings.ts'
import { log } from './log.ts'
import { type BenchCase, briefKey, type Judge, type Matter } from './matter.ts'
import { type Interval, mean, type Scale, surely } from './measures.ts'
import { MIXES, type Mix, type Outcome, outcomeOf, partsOf, scoresOf } from './scoring.ts'

/** What the judges reached, set by set. The parts are never added into one number. */

export type SetResult = {
  readonly task: BenchCase['task']
  readonly suite: BenchCase['suite']
  readonly set: string
  /** The cases that count, and those a judge has not wholly heard. */
  readonly cases: number
  readonly unheard: number
  readonly right: Interval | null
  readonly first: {
    readonly hits: number
    readonly chance: number
    readonly upper: number
    readonly of: number
  } | null
  readonly fits: Interval | null
}

export type Heard = ReadonlyMap<string, Answer>
export const heardBy = (folder: string, judge: Pick<Judge, 'model' | 'revision'>): Heard =>
  new Map(Answers.read(folder, judge).map((answer) => [unitId(answer), answer]))

/** The parts of each take of a case, or null while one was not heard. A take the judge could not read has failed it. */
export const partsOfCase = (
  { asked, centroids }: Pick<Matter, 'asked' | 'centroids'>,
  heard: Heard,
  one: BenchCase,
  variant: Variant = 'plain',
) => {
  const parts = one.takes.flatMap(({ sha256, brief, file }) => {
    const key = briefKey(one.task, brief ?? one.brief)
    const answer = heard.get(unitId({ key, sha256, variant }))
    const questions = asked.get(key)
    if (answer === undefined || questions === undefined || 'failed' in answer.said) return []
    const centroid = centroids.get(file) ?? 0
    return [partsOf({ take: answer.said, asked: questions, centroid })]
  })
  return parts.length === one.takes.length ? parts : null
}

/** Cases that are no independent witnesses stand together: the faults of one take, the words of one brief. */
const clusterOf = (one: BenchCase): string => {
  const { truth } = one
  const better = truth.kind === 'pair' ? one.takes.find(({ take }) => take === truth.better) : null
  return better?.sha256 ?? one.id
}

const isTold = (one: BenchCase): boolean => one.sure !== 'inferred' && one.truth.kind !== 'held-out'

export const resultOf = (matter: Matter, heard: Heard, cases: readonly BenchCase[], mix: Mix) => {
  const told = cases.map((one) => {
    const parts = partsOfCase(matter, heard, one)
    return { one, outcome: parts && outcomeOf(one, one.truth, scoresOf(parts, mix)) }
  })
  const known = told.flatMap(({ one, outcome }) => (outcome === null ? [] : [{ one, outcome }]))
  const clusters = (value: (outcome: Outcome) => number | null | undefined, scale: Scale) =>
    surely(
      [...Map.groupBy(known, ({ one }) => clusterOf(one)).values()].map((some) =>
        some.flatMap(({ outcome }) => {
          const number = value(outcome)
          return typeof number === 'number' ? [number] : []
        }),
      ),
      scale,
    )
  const firsts = known.flatMap(({ outcome }) => (outcome.first ? [outcome.first] : []))
  return {
    cases: known.length,
    unheard: told.length - known.length,
    right: clusters(({ right }) => right, cases[0]?.truth.kind === 'ratings' ? 'rank' : 'share'),
    first:
      firsts.length === 0
        ? null
        : {
            hits: firsts.reduce((sum, { hit }) => sum + hit, 0),
            chance: firsts.reduce((sum, { chance }) => sum + chance, 0),
            upper: mean(firsts.map(({ upper }) => upper)),
            of: firsts.length,
          },
    fits: clusters(({ fits }) => fits, 'rank'),
  }
}

export const setsOf = (cases: readonly BenchCase[]) => [
  ...Map.groupBy(cases.filter(isTold), ({ set }) => set).values(),
]

const shown = (interval: Interval | null, percent: boolean): string => {
  if (interval === null) return '-'
  const each = (value: number) => (percent ? (value * 100).toFixed(0) : value.toFixed(2))
  return `${each(interval.value)} (${each(interval.low)} to ${each(interval.high)})`
}

export const report = (folder: string, matter: Matter): void => {
  for (const task of ['sound', 'music'] as const) {
    const sets = setsOf(matter.cases.filter((one) => one.task === task))
    for (const judge of matter.judges.filter(({ tasks }) => tasks.includes(task))) {
      const heard = heardBy(folder, judge)
      if (heard.size === 0) continue
      log(`\n## ${judge.model}, ${task}`)
      for (const cases of sets) {
        const [first] = cases
        if (first === undefined) continue
        const isRated = first.truth.kind === 'ratings'
        const cells = Object.entries(MIXES).map(([name, mix]) => {
          const result = resultOf(matter, heard, cases, mix)
          const best = result.first && ` 1st ${result.first.hits.toFixed(1)}/${result.first.of}`
          const fits = isRated ? ` fit ${shown(result.fits, false)}` : ''
          return `  ${name.padEnd(15)} ${shown(result.right, !isRated)}${fits}${best ?? ''}`
        })
        const { cases: known, unheard, first: top } = resultOf(matter, heard, cases, MIXES.judge)
        const chance = top ? `, first by chance ${top.chance.toFixed(1)}` : ''
        log(`${first.set}: ${known} cases${unheard ? `, ${unheard} unheard` : ''}${chance}`)
        log(cells.join('\n'))
      }
    }
  }
}
