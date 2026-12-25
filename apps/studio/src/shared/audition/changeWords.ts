import type { SheetFiles } from './auditionApi'
import type { CueSheet } from './cueSheet'
import { CueSheetChange } from './cueSheetChange'

/** What a push changes, in the words a person reads before it is sent (docs/specs/010-audition/audition.md, The push). */

/** The most names a line gives before it counts the rest. */
const NAMED = 5

const listed = (names: readonly string[]): string =>
  names.length <= NAMED
    ? names.join(', ')
    : `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more`

const counted = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`

const OF_THE_GAME = {
  name: 'its name',
  about: 'what it is about',
  sound: 'how it should sound',
  groups: 'its headings',
  voices: 'its voices',
  scenes: 'its scenes',
} as const

const OF_A_MOMENT: Readonly<Record<string, string>> = {
  group: 'heading',
  when: 'words',
  waits: 'what it waits for',
}

const namesOf = (sheet: CueSheet): ReadonlyMap<string, string> =>
  new Map(sheet.moments.map((one) => [one.id, one.name]))

const differing = (before: SheetFiles, after: SheetFiles): number =>
  Object.entries(after).filter(([path, name]) => before[path] !== name).length

type Pushed = { readonly sheet: CueSheet; readonly files: SheetFiles }

/** The first sheet of a game is told against one of the same game without a moment. */
const emptied = (sheet: CueSheet): CueSheet => ({ ...sheet, moments: [], scenes: [] })

const named = (names: ReadonlyMap<string, string>, ids: readonly string[]): string =>
  listed(ids.map((id) => names.get(id) ?? id))

const line = (count: number, said: () => string): readonly string[] => (count === 0 ? [] : [said()])

/** One line for every kind of change; none for a sheet that was sent before as it is. */
const of = (was: Pushed | null, is: Pushed): readonly string[] => {
  const before = was?.sheet ?? emptied(is.sheet)
  const { game, moments, lines, languages, isReordered } = CueSheetChange.between(before, is.sheet)
  const [old, now] = [namesOf(before), namesOf(is.sheet)]
  const files = differing(was?.files ?? {}, is.files)
  return [
    ...line(game.length, () => `Changed: ${game.map((part) => OF_THE_GAME[part]).join(', ')}`),
    ...line(
      moments.fresh.length,
      () => `${counted(moments.fresh.length, 'new moment')}: ${named(now, moments.fresh)}`,
    ),
    ...moments.renamed.map(
      ({ from, to }) => `${now.get(to)}: ${from} is called ${to} now; its choice stays`,
    ),
    ...moments.split.map(
      ({ from, into }) =>
        `${old.get(from)} is split into ${named(now, into)}; each begins with its choice`,
    ),
    ...moments.joined.map(
      ({ from, into }) => `${named(old, from)} are one now, ${now.get(into)}; it has both choices`,
    ),
    ...line(
      moments.gone.length,
      () =>
        `${counted(moments.gone.length, 'moment')} set aside with what was chosen: ${named(old, moments.gone)}`,
    ),
    ...line(
      moments.changed.length,
      () =>
        `${counted(moments.changed.length, 'changed moment')}: ${listed(
          moments.changed.map(
            ({ id, what }) =>
              `${now.get(id)} (${what.map((part) => OF_A_MOMENT[part] ?? part).join(', ')})`,
          ),
        )}`,
    ),
    ...(isReordered ? ['The moments stand in another order'] : []),
    ...line(lines.fresh.length, () => counted(lines.fresh.length, 'new line')),
    ...line(lines.gone.length, () => `${counted(lines.gone.length, 'line')} set aside`),
    ...line(lines.changed.length, () => counted(lines.changed.length, 'reworded line')),
    ...line(languages.fresh.length, () => `New languages: ${languages.fresh.join(', ')}`),
    ...line(languages.gone.length, () => `Languages gone: ${languages.gone.join(', ')}`),
    ...line(files, () => counted(files, 'new or changed file')),
  ]
}

export const ChangeWords = { of } as const
