import { Prints } from './prints'

/**
 * A set that differs (docs/specs/009-generation/audio-judges.md): each next take is the best one less its likeness to
 * the nearest that is in. Ten winners by score alone would be one sound, ten times.
 */

export type Contender = {
  readonly id: string
  /** The idea it was made from. */
  readonly idea: string
  readonly score: number
  readonly print: string
}

export type LeftOut = 'too alike' | 'of an idea that is in twice' | 'others were better'

export type Differing = {
  /** In the order they were taken. */
  readonly chosen: readonly string[]
  /** Everybody else, and why. */
  readonly left: ReadonlyMap<string, LeftOut>
}

type Wanted = {
  /** How many the set holds, those that are in before counted too. */
  readonly most: number
  readonly tooAlike: number
  /** What is in whatever its score: what a person put in the pool. */
  readonly held?: readonly Contender[]
  /** What the score weighs against the likeness; the likeness has the rest. */
  readonly score?: number
}

const SCORE_SHARE = 0.7
const MOST_OF_AN_IDEA = 2

type Read = Contender & { readonly numbers: Float32Array }

const readOf = (take: Contender): Read => ({ ...take, numbers: Prints.read(take.print) })

const nearest = (take: Read, chosen: readonly Read[]): number =>
  chosen.reduce((most, one) => Math.max(most, Prints.likeness(take.numbers, one.numbers)), 0)

const choose = (
  contenders: readonly Contender[],
  { most, tooAlike, held = [], score = SCORE_SHARE }: Wanted,
): Differing => {
  const chosen = held.map(readOf)
  const isIn = new Set(held.map(({ id }) => id))
  let waiting = contenders.filter(({ id }) => !isIn.has(id)).map(readOf)
  const left = new Map<string, LeftOut>()
  while (chosen.length < most && waiting.length > 0) {
    const weighed = waiting.map((take) => ({ take, likeness: nearest(take, chosen) }))
    for (const { take, likeness } of weighed) {
      if (likeness >= tooAlike) left.set(take.id, 'too alike')
      else if (chosen.filter(({ idea }) => idea === take.idea).length >= MOST_OF_AN_IDEA)
        left.set(take.id, 'of an idea that is in twice')
    }
    const open = weighed.filter(({ take }) => !left.has(take.id))
    const worthOf = ({ take, likeness }: (typeof open)[number]) =>
      score * take.score - (1 - score) * likeness
    const [first, ...others] = open
    if (first === undefined) break
    const next = others.reduce((best, one) => (worthOf(one) > worthOf(best) ? one : best), first)
    chosen.push(next.take)
    waiting = open.filter((one) => one !== next).map(({ take }) => take)
  }
  for (const { id } of waiting) if (!left.has(id)) left.set(id, 'others were better')
  return { chosen: chosen.map(({ id }) => id), left }
}

export const Differing = { choose } as const
