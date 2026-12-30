import type { CastingLine } from '../../../../shared/casting/castingApi'

/** The ten of a casting as they stand on the page (docs/specs/010-audition/audition.md, The ten; The notes). */

type Listed = CastingLine['shortlist'][number]

/** A number that looks drawn, always the same for the same words. */
const drawn = (words: string): number => {
  let hash = 2_166_136_261
  for (const letter of words) hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 16_777_619)
  hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_519)
  return (hash ^ (hash >>> 13)) >>> 0
}

/**
 * Mixed, so that no place says what the judge thinks, and always in the same way. What a later pass found stands behind
 * the first, so that a casting that goes on moves as few keys as it can. Without a judge they stand as they were made.
 */
const mixed = ({ id, shortlist, good }: Pick<CastingLine, 'id' | 'shortlist' | 'good'>): Listed[] =>
  good === null
    ? [...shortlist]
    : shortlist.toSorted(
        (one, other) =>
          Number.parseInt(one.take, 10) - Number.parseInt(other.take, 10) ||
          drawn(`${id} ${one.take}`) - drawn(`${id} ${other.take}`),
      )

/**
 * How well a sound fits its moment beside the others of its ten; of ten that were made from a sound in hand, only
 * whether it is what the moment asks for.
 */
export type Fit = 'best' | 'well' | 'least' | 'fits' | 'misses'

/** Those that a judge heard, in its order: the fit is only a part of what that goes by. */
const inOrder = (shortlist: readonly Listed[]): readonly Listed[] =>
  shortlist
    .filter(({ rank }) => rank !== null)
    .toSorted((one, other) => (one.rank ?? 0) - (other.rank ?? 0))

/** Which place one has among these, from 1; those in a tie share it. Null when nobody judged it. */
const placeOf = (shortlist: readonly Listed[], file: string): number | null => {
  const order = inOrder(shortlist)
  const own = order.find((one) => one.file === file)
  return own === undefined ? null : order.findIndex(({ rank }) => rank === own.rank) + 1
}

/** The three that fit best, the three that fit least, and those between; null when nobody judged them. */
const fitOf = (shortlist: readonly Listed[], file: string): Fit | null => {
  const place = placeOf(shortlist, file)
  if (place === null) return null
  const { length } = inOrder(shortlist)
  const third = Math.round(length / 3)
  if (place <= Math.max(1, third)) return 'best'
  return place > length - third ? 'least' : 'well'
}

/** What was passed by: of those that fit best, the first that he left. */
const passedBy = (shortlist: readonly Listed[], isLeft: (one: Listed) => boolean): Listed | null =>
  inOrder(shortlist).find((one) => fitOf(shortlist, one.file) === 'best' && isLeft(one)) ?? null

export const TheTen = { mixed, placeOf, fitOf, passedBy } as const
