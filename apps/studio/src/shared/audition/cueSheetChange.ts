import { CueSheet, type Moment, type SpokenLine } from './cueSheet'

/**
 * What a game changed from one cue sheet to the next, in the words a person reads before it is pushed. What was chosen
 * follows it: a renamed moment keeps its picks, each half of a split one starts with them, and what is gone is set aside
 * (docs/specs/010-audition/audition.md, The push).
 */

type Entry = { readonly id: string; readonly was?: readonly string[] | undefined }

export type EntryChanges<Changed> = {
  readonly fresh: readonly string[]
  readonly renamed: readonly { readonly from: string; readonly to: string }[]
  readonly split: readonly { readonly from: string; readonly into: readonly string[] }[]
  readonly joined: readonly { readonly from: readonly string[]; readonly into: string }[]
  readonly gone: readonly string[]
  readonly changed: readonly Changed[]
}

export type MomentChange = { readonly id: string; readonly what: readonly string[] }
export type LineChange = { readonly id: string; readonly languages: readonly string[] }

const OF_THE_GAME = ['name', 'about', 'sound', 'groups', 'voices', 'scenes'] as const

export type CueSheetChange = {
  /** What changed about the game itself, beside its moments. */
  readonly game: readonly (typeof OF_THE_GAME)[number][]
  readonly moments: EntryChanges<MomentChange>
  readonly lines: EntryChanges<LineChange>
  /** Whether the moments that stayed stand in another order. */
  readonly isReordered: boolean
  readonly languages: { readonly fresh: readonly string[]; readonly gone: readonly string[] }
}

const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

const isOneOf =
  (known: ReadonlySet<string>) =>
  (one: string): boolean =>
    known.has(one)

/** What stood under each entry before: its own id, or every former name that is really there. */
const formerOf = <E extends Entry>(entry: E, before: ReadonlyMap<string, E>): readonly E[] =>
  [entry.id, ...(before.has(entry.id) ? [] : (entry.was ?? []))]
    .map((one) => before.get(one))
    .filter((one) => one !== undefined)

const compareEntries = <E extends Entry, Changed>(
  was: readonly E[],
  is: readonly E[],
  changeOf: (from: E, to: E) => Changed | null,
): EntryChanges<Changed> => {
  const before = new Map(was.map((one) => [one.id, one]))
  const pairs = is.map((entry) => ({ entry, former: formerOf(entry, before) }))
  const heirs = new Map<string, string[]>()
  for (const { entry, former } of pairs)
    for (const one of former) heirs.set(one.id, [...(heirs.get(one.id) ?? []), entry.id])
  const isSplit = isOneOf(
    new Set([...heirs].filter(([, into]) => into.length > 1).map(([from]) => from)),
  )
  const single = pairs.flatMap(({ entry, former: [first, ...others] }) =>
    first === undefined || others.length > 0 || isSplit(first.id)
      ? []
      : [{ from: first, to: entry }],
  )
  return {
    fresh: pairs.filter(({ former }) => former.length === 0).map(({ entry }) => entry.id),
    renamed: single
      .filter(({ from, to }) => from.id !== to.id)
      .map(({ from, to }) => ({ from: from.id, to: to.id })),
    split: [...heirs].filter(([from]) => isSplit(from)).map(([from, into]) => ({ from, into })),
    joined: pairs
      .filter(({ former }) => former.length > 1)
      .map(({ entry, former }) => ({ from: former.map((one) => one.id), into: entry.id })),
    gone: was.map((one) => one.id).filter((one) => !heirs.has(one)),
    changed: single
      .map(({ from, to }) => changeOf(from, to))
      .filter((one): one is NonNullable<typeof one> => one !== null),
  }
}

const PARTS = ['name', 'group', 'when', 'waits', 'picture', 'sound', 'music'] as const

/** Lines are told of by themselves; the rest of the narration belongs to the moment. */
const frameOf = (moment: Moment) => ({ ...moment.narration, lines: undefined })

const momentChange = (from: Moment, to: Moment): MomentChange | null => {
  const what = [
    ...PARTS.filter((part) => !isSame(from[part], to[part])),
    ...(isSame(frameOf(from), frameOf(to)) ? [] : ['narration']),
  ]
  return what.length === 0 ? null : { id: to.id, what }
}

const lineChange = (from: SpokenLine, to: SpokenLine): LineChange | null => {
  const spoken = [...new Set([...Object.keys(from.words), ...Object.keys(to.words)])]
  const languages = spoken.filter((one) => from.words[one] !== to.words[one])
  return languages.length === 0 ? null : { id: to.id, languages }
}

const missing = (from: readonly string[], among: readonly string[]) =>
  from.filter((one) => !among.includes(one))

const idsOf = (entries: readonly Entry[]): readonly string[] => entries.map((one) => one.id)

const between = (before: CueSheet, after: CueSheet): CueSheetChange => ({
  game: OF_THE_GAME.filter((part) => !isSame(before[part], after[part])),
  moments: compareEntries(before.moments, after.moments, momentChange),
  isReordered: !isSame(
    idsOf(before.moments).filter(isOneOf(new Set(idsOf(after.moments)))),
    idsOf(after.moments).filter(isOneOf(new Set(idsOf(before.moments)))),
  ),
  lines: compareEntries(CueSheet.linesOf(before), CueSheet.linesOf(after), lineChange),
  languages: {
    fresh: missing(after.languages, before.languages),
    gone: missing(before.languages, after.languages),
  },
})

const isEmpty = (entries: EntryChanges<unknown>): boolean =>
  Object.values(entries).every((list) => list.length === 0)

const isNothing = ({ game, moments, lines, languages, isReordered }: CueSheetChange): boolean =>
  !isReordered &&
  isEmpty(moments) &&
  isEmpty(lines) &&
  game.length + languages.fresh.length + languages.gone.length === 0

export const CueSheetChange = { between, isNothing } as const
