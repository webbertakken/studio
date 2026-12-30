import { JudgeLimits } from '../../src/shared/types/audioJudge.ts'
import { type BenchCase, briefKey } from './matter.ts'

/**
 * What has to be heard, take by take: a take is heard once for each brief it stands under, however many cases hold it,
 * and what was heard before is not heard again.
 */

/** The same take, changed in a way that should change no judgement. */
export const VARIANTS = ['plain', 'again', 'louder', 'softer', 'padded'] as const
export type Variant = (typeof VARIANTS)[number]

export type Unit = {
  readonly task: BenchCase['task']
  /** Its brief's questions. */
  readonly key: string
  readonly file: string
  readonly sha256: string
  readonly seconds: number
  readonly variant: Variant
}

export const unitId = ({
  key,
  sha256,
  variant,
}: Pick<Unit, 'key' | 'sha256' | 'variant'>): string => `${key}/${sha256}/${variant}`

/** Every take of the cases under its brief, once. */
export const unitsOf = (
  cases: readonly BenchCase[],
  variant: Variant = 'plain',
): readonly Unit[] => [
  ...new Map(
    cases
      .flatMap(({ task, brief, takes }) =>
        takes.map(({ file, sha256, seconds, brief: own }) => ({
          task,
          key: briefKey(task, own ?? brief),
          file,
          sha256,
          seconds,
          variant,
        })),
      )
      .map((unit) => [unitId(unit), unit]),
  ).values(),
]

/** The most sound in one request, in seconds, so that what a stop loses is small. */
const MOST_SECONDS = 600

/** The units as hearings: takes of one brief together, as many as a hearing holds. */
export const hearingsOf = (
  units: readonly Unit[],
  heard: ReadonlySet<string>,
): readonly (readonly Unit[])[] => {
  const byBrief = Map.groupBy(
    units.filter((unit) => !heard.has(unitId(unit))),
    ({ key, variant }) => `${key}/${variant}`,
  )
  return [...byBrief.values()].flatMap((some) => {
    const hearings: Unit[][] = []
    let seconds = Infinity
    for (const unit of some) {
      const last = hearings.at(-1)
      const isFull = last !== undefined && last.length >= JudgeLimits.takes[unit.task]
      if (last === undefined || isFull || seconds + unit.seconds > MOST_SECONDS) {
        hearings.push([unit])
        seconds = unit.seconds
      } else {
        last.push(unit)
        seconds += unit.seconds
      }
    }
    return hearings
  })
}
