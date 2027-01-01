// Finds a name by what somebody types of it: its letters in order, the first letters of its words, its words in any order,
// without accents, and with one slip.

const WORD_START = 8
const FOLLOWS = 6
const NAME_START = 4
const MOST_GAP = 3
/** Shorter words have no room for a slip: nearly every name would fit. */
const SLIP_FROM = 4

/** Each letter as it is compared: small and without its accent, one for one, so that places stay true. */
const plain = (text: string): readonly string[] =>
  Array.from(text, (letter) => letter.normalize('NFD').charAt(0).toLowerCase())

const isLetter = (letter: string | undefined) =>
  letter !== undefined && /[\p{L}\p{N}]/u.test(letter)

type Path = { readonly score: number; readonly at: readonly number[]; readonly firm: number }

/** The best way to read the letters of `word` in `name`, in order; none when they are scattered over it. */
const inOrder = (word: readonly string[], name: readonly string[]): Path | null => {
  const startsWord = name.map((_, place) => !isLetter(name[place - 1]))
  let ends = new Map<number, Path>()
  for (const [index, letter] of word.entries()) {
    const next = new Map<number, Path>()
    for (const [place, there] of name.entries()) {
      if (there !== letter) continue
      const own = startsWord[place] ? WORD_START + (place === 0 ? NAME_START : 0) : 0
      const from: readonly (readonly [number, Path])[] =
        index === 0
          ? [[-1, { score: 0, at: [], firm: 0 }]]
          : [...ends].filter(([end]) => end < place)
      for (const [end, path] of from) {
        const follows = index > 0 && end === place - 1
        const gap = index === 0 ? 0 : Math.min(place - end - 1, MOST_GAP)
        const score = path.score + Math.max(own, follows ? FOLLOWS : 0) - gap
        if (score <= (next.get(place)?.score ?? -Infinity)) continue
        const isFirm = follows || startsWord[place] === true
        next.set(place, { score, at: [...path.at, place], firm: path.firm + Number(isFirm) })
      }
    }
    ends = next
  }
  return (
    [...ends.values()]
      .filter((path) => path.firm * 2 >= word.length)
      .toSorted((one, other) => other.score - one.score)[0] ?? null
  )
}

/** The word with one letter too many taken out, or two that changed places put back. */
const slips = (word: readonly string[]): readonly (readonly string[])[] =>
  word.flatMap((letter, place) => {
    const without = word.toSpliced(place, 1)
    const after = word[place + 1]
    return after === undefined ? [without] : [without, word.toSpliced(place, 2, after, letter)]
  })

const withSlip = (word: readonly string[], name: readonly string[]): Path | null =>
  inOrder(word, name) ??
  (word.length < SLIP_FROM
    ? null
    : (slips(word)
        .flatMap((mended) => inOrder(mended, name) ?? [])
        .toSorted((one, other) => other.score - one.score)[0] ?? null))

type Reading = typeof inOrder

/** The things in which every word that was typed is read, the best first. */
const readBy = <Named extends { readonly name: string }>(
  read: Reading,
  typed: string,
  things: readonly Named[],
) => {
  const words = typed.trim().split(/\s+/u).map(plain)
  return things
    .flatMap((thing) => {
      const name = plain(thing.name)
      const paths = words.map((word) => read(word, name))
      if (!paths.every((path) => path !== null)) return []
      const score = paths.reduce((total, path) => total + path.score, 0)
      return [{ thing, score, at: new Set(paths.flatMap((path) => path.at)) }]
    })
    .toSorted(
      (one, other) => other.score - one.score || one.thing.name.length - other.thing.name.length,
    )
    .map(({ thing, at }) => ({ ...thing, at }))
}

/** A thing, with the letters of its name that were meant, by their place. */
export type Found<Named> = Named & { readonly at: ReadonlySet<number> }

/**
 * The things whose name fits what was typed, the best first; all of them while nothing is. A slip is forgiven only where
 * no name fits as it was typed.
 */
export const findByName = <Named extends { readonly name: string }>(
  typed: string,
  things: readonly Named[],
): readonly Found<Named>[] => {
  if (typed.trim() === '') return things.map((thing) => ({ ...thing, at: new Set<number>() }))
  const found = readBy(inOrder, typed, things)
  return found.length > 0 ? found : readBy(withSlip, typed, things)
}
