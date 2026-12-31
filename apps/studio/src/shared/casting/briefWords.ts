import { z } from 'zod'
import { JudgeLimits } from '../types/audioJudge'

/** What every brief of a casting is written with (docs/specs/010-audition/castings.md, The brief). */

const names = z.array(z.string())

/** What a person said since the sheet was written. */
export const since = z.object({
  /** What was asked since, the game's before the moment's, the newest last. */
  wishes: names,
  /** The names of what is in the pool. */
  liked: names,
  refused: z.array(
    z.object({
      name: z.string(),
      why: z.string(),
      /** What it was made from, for the writer alone; not known of what was turned down before it was kept. */
      prompt: z.string().optional(),
    }),
  ),
  /** The idea the first ones begin at. */
  from: z.object({ name: z.string(), prompt: z.string() }).nullable(),
})
export type Since = z.infer<typeof since>

export const NOTHING_SINCE: Since = { wishes: [], liked: [], refused: [], from: null }

/** The longest the sheet's own words may be of each kind, so that the wishes always fit behind them. */
const PART_MOST = 600
const part = (words: string): string => words.slice(0, PART_MOST)

const list = (before: string, items: readonly string[]): readonly string[] =>
  items.length === 0 ? [] : [`${before}: ${items.join('; ')}.`]

/** So much of a hearing's brief is kept for what a person said since, however long the sheet is. */
const SINCE_MOST = 1_600

const ofPerson = ({ refused, wishes }: Since, liked: readonly string[]): string =>
  [
    ...liked,
    ...list(
      'He does not like',
      refused.slice(-12).map(({ name, why }) => `${name} (${why})`),
    ),
    ...(wishes.length === 0
      ? []
      : ['What he asked since. It goes before all of the above, and the last goes first:']),
    ...wishes.map((wish) => `- ${wish}`),
  ]
    .join('\n')
    .slice(-SINCE_MOST)

/** A whole brief: what the sheet says, then what a person said since, in as many characters as a judge reads. */
const whole = (
  ofSheet: readonly string[],
  said: Since,
  { liked }: { readonly liked: readonly string[] },
): string => {
  const person = ofPerson(said, liked)
  const room = JudgeLimits.brief - person.length - 1
  return `${ofSheet.join('\n').slice(0, room)}\n${person}`.trimEnd()
}

export const BriefWords = { part, list, whole } as const
