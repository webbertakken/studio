// Bursts (information-architecture.md, Explore): people make things in runs, tens of the same sprite in an hour. A
// burst is one maker's run of one thing: the same kind, prompts that begin alike, never three hours apart. Explore
// shows each as one stack, so one person's afternoon does not fill the wall.
import { Codec, type Decoder } from './kernel'
import { decodeLibraryItem, type LibraryItem } from './library'

/** One work of a burst, as its strip shows it. */
export type BurstMember = Pick<LibraryItem, 'id' | 'face' | 'wantsPoster'>

export type LibraryBurst = {
  /** The newest work, the one on top. */
  readonly lead: LibraryItem
  /** Every work of the burst, newest first, the lead included. */
  readonly members: ReadonlyArray<BurstMember>
  /** When its oldest work was made. */
  readonly until: string
}

export type LibraryBurstPage = {
  readonly bursts: ReadonlyArray<LibraryBurst>
  /** The cursor of the page after this one; null on the last page. */
  readonly next: string | null
}

const ALIKE_WORDS = 5
const LONGEST_PAUSE_MS = 3 * 60 * 60 * 1000

/** What a burst's works share; null for a work without words, which stands alone. */
const themeOf = (item: LibraryItem): string | null => {
  const words = (item.prompt ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return words.length === 0
    ? null
    : [item.maker?.id ?? item.project, item.kind, ...words.slice(0, ALIKE_WORDS)].join(' ')
}

const follows = (burst: LibraryBurst, madeAt: string): boolean =>
  Date.parse(burst.until) - Date.parse(madeAt) <= LONGEST_PAUSE_MS

/** `later` bursts, each joined to the one of `bursts` it continues, else after them. */
const join = (
  bursts: ReadonlyArray<LibraryBurst>,
  later: ReadonlyArray<LibraryBurst>,
): ReadonlyArray<LibraryBurst> => {
  const joined = [...bursts]
  const newest = new Map<string, number>()
  bursts.forEach((burst, index) => {
    const theme = themeOf(burst.lead)
    if (theme !== null) newest.set(theme, index)
  })
  for (const burst of later) {
    const theme = themeOf(burst.lead)
    const index = theme === null ? undefined : newest.get(theme)
    const open = index === undefined ? undefined : joined[index]
    if (index !== undefined && open && follows(open, burst.lead.madeAt)) {
      joined[index] = {
        lead: open.lead,
        members: [...open.members, ...burst.members],
        until: burst.until,
      }
    } else {
      if (theme !== null) newest.set(theme, joined.length)
      joined.push(burst)
    }
  }
  return joined
}

export const Bursts = {
  /** The bursts of `items`, which are newest first; a burst stands where its newest work does. */
  of: (items: ReadonlyArray<LibraryItem>): ReadonlyArray<LibraryBurst> =>
    join(
      [],
      items.map((item) => ({
        lead: item,
        members: [{ id: item.id, face: item.face, wantsPoster: item.wantsPoster }],
        until: item.madeAt,
      })),
    ),
  join,
} as const

export const decodeLibraryBurstPage: Decoder<LibraryBurstPage> = Codec.object({
  bursts: Codec.array(
    Codec.object({
      lead: decodeLibraryItem,
      members: Codec.array(
        Codec.object({
          id: Codec.string,
          face: Codec.nullable(Codec.string),
          wantsPoster: Codec.boolean,
        }),
      ),
      until: Codec.string,
    }),
  ),
  next: Codec.nullable(Codec.string),
})
