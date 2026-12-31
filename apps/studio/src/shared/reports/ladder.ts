/** What the points of fixed bugs and built ideas lead to (docs/specs/012-reports/reports.md, Points). */

export type Step = { readonly points: number; readonly name: string }

const STEPS: readonly Step[] = [
  { points: 1, name: 'Contributor' },
  { points: 5, name: 'Sharp Eye' },
  { points: 10, name: 'Trusted Voice' },
  { points: 25, name: 'Helping Hand' },
  { points: 50, name: 'Quality Keeper' },
  { points: 100, name: 'Path Finder' },
  { points: 250, name: 'Guiding Light' },
  { points: 500, name: 'Co-creator' },
]

export type Medal = 'bronze' | 'silver' | 'gold'

const MEDALS: Readonly<Record<number, Medal>> = { 1: 'bronze', 2: 'silver', 3: 'gold' }

export const Ladder = {
  /** The step that was reached last, or null before the first. */
  reached: (points: number): Step | null => STEPS.findLast((step) => points >= step.points) ?? null,

  /** The one step to reach next; those beyond it are told of nowhere. Null once all are reached. */
  next: (points: number): Step | null => STEPS.find((step) => points < step.points) ?? null,

  /** The medal of one report, by what it earned; a sum has none. */
  medalOf: (points: number): Medal | null => MEDALS[points] ?? null,
} as const

/** `1 point`, `7 points`. */
export const pointsInWords = (points: number): string =>
  `${points} ${points === 1 ? 'point' : 'points'}`
