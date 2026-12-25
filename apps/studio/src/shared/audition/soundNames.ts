import type { Way } from './soundChoice'

/**
 * What a sound that was made from another is called (docs/specs/010-audition/audition.md, Sounds). A name says the last
 * thing that was done and never the whole way there, so it stays short however far a sound is refined.
 */

/** The longest name a take is filed under. */
const NAME_MOST = 64
const TRY = /, try (\d+)$/u
/** The room ", try 99999" takes. */
const TRY_ROOM = 12

/** The name that all tries of the same words share. */
const root = (name: string): string =>
  name
    .replace(TRY, '')
    .slice(0, NAME_MOST - TRY_ROOM)
    .trimEnd()

/** The highest try among `names` that was made with the words of `name`; 0 for none. */
const lastTry = (name: string, names: readonly string[]): number =>
  names
    .filter((other) => root(other) === root(name))
    .reduce((most, other) => Math.max(most, Number(TRY.exec(other)?.[1] ?? 0)), 0)

const nthTry = (name: string, count: number): string => `${root(name)}, try ${count}`

const bent = (take: string, words: string): string => `${take}, ${words}`

const capital = (words: string): string => words.replace(/^./u, (letter) => letter.toUpperCase())

/** What a pad says beside the sound it was made from: "Knot on wood, higher", a bend of that take, is "Higher". */
const short = (way: Way, name: string, take: string): string => {
  if (way === 'again') return capital(TRY.exec(name)?.[0].slice(2) ?? name)
  return way === 'bend' && name.startsWith(`${take}, `)
    ? capital(name.slice(take.length + 2))
    : name
}

export const SoundNames = { root, lastTry, nthTry, bent, short } as const
