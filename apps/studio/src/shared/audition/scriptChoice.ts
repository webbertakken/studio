import { z } from 'zod'
import { type Moment, SheetFields, type SpokenLine } from './cueSheet'

/**
 * What a person did with the lines of a moment (docs/specs/010-audition/audition.md, Narration): words written anew, lines
 * that are never said, and lines the game does not have yet. The game's own lines stay on its sheet; only what differs
 * stands here, so that a line the game writes anew is seen.
 */

/** The most lines one moment holds: the game's own and those that were added. */
export const LINES_MOST = 40

const spoken = z.record(SheetFields.language, SheetFields.words)

const editedLine = z.strictObject({
  id: SheetFields.id,
  /** What was written here, by language. */
  words: spoken.default({}),
  /** What the game said as those words were written. */
  over: spoken.default({}),
  /** A line the game does not have. */
  isAdded: z.boolean().default(false),
  /** A line the game has and is never to say. */
  isOut: z.boolean().default(false),
})

const scriptChoice = z.strictObject({
  lines: z.array(editedLine).max(LINES_MOST),
  settled: z.boolean(),
})

/** What a person may save: a line stands in it once. */
const saved = scriptChoice.refine(
  ({ lines }) => new Set(lines.map((one) => one.id)).size === lines.length,
  'a line stands in it once',
)

export type Words = Readonly<Record<string, string>>
export type EditedLine = z.infer<typeof editedLine>
export type ScriptChoice = z.infer<typeof scriptChoice>

/** A line as it stands before the person. */
export type StandingLine = {
  readonly id: string
  /** What is said, in every language there is a text in. */
  readonly words: Words
  /** What the game says today; empty for a line that was added here. */
  readonly today: Words
  readonly isAdded: boolean
  readonly isOut: boolean
  /** The languages that were written anew here. */
  readonly written: readonly string[]
  /** The languages the game wrote anew after it was written here. */
  readonly alsoTheirs: readonly string[]
  /** Today's recordings, by language. */
  readonly now: Words
}

const NONE: ScriptChoice = { lines: [], settled: false }

const without = (words: Words, language: string): Record<string, string> =>
  Object.fromEntries(Object.entries(words).filter(([one]) => one !== language))

const standing = (line: SpokenLine | null, edit: EditedLine | undefined, id: string) => {
  const today: Words = line?.words ?? {}
  const own: Words = edit?.words ?? {}
  return {
    id,
    words: { ...today, ...own },
    today,
    isAdded: line === null,
    isOut: edit?.isOut ?? false,
    written: Object.keys(own),
    alsoTheirs: Object.keys(own).filter(
      (language) => line !== null && (edit?.over[language] ?? '') !== (today[language] ?? ''),
    ),
    now: line?.now ?? {},
  }
}

/** The lines of a moment as they are to be said: the game's own in its order, then those that were added. */
const linesOf = (
  { narration }: Pick<Moment, 'narration'>,
  { lines }: ScriptChoice,
): readonly StandingLine[] => {
  const own = narration?.lines ?? []
  const editOf = (id: string) => lines.find((one) => one.id === id)
  return [
    ...own.map((line) => standing(line, editOf(line.id), line.id)),
    ...lines
      .filter(({ id, isAdded }) => isAdded && own.every((one) => one.id !== id))
      .map((edit) => standing(null, edit, edit.id)),
  ]
}

const isBare = ({ words, isOut }: EditedLine): boolean => Object.keys(words).length === 0 && !isOut

/** Changes one line; a line of the game that nothing is left of is as the game has it. */
const edited = (
  choice: ScriptChoice,
  id: string,
  change: (line: EditedLine) => EditedLine,
): ScriptChoice => {
  const known = choice.lines.find((one) => one.id === id)
  const line = change(known ?? { id, words: {}, over: {}, isAdded: false, isOut: false })
  const lines =
    known === undefined
      ? [...choice.lines, line]
      : choice.lines.map((one) => (one.id === id ? line : one))
  return { lines: lines.filter((one) => !isBare(one)), settled: false }
}

/** Writes a line anew in one language. The game's own words written again, or no words, are no change. */
const write = (
  choice: ScriptChoice,
  { id, today, isAdded }: Pick<StandingLine, 'id' | 'today' | 'isAdded'>,
  language: string,
  text: string,
): ScriptChoice => {
  const words = text.trim()
  const game = today[language]
  return edited(choice, id, (line) =>
    words === '' || words === game
      ? { ...line, words: without(line.words, language), over: without(line.over, language) }
      : {
          ...line,
          isAdded,
          words: { ...line.words, [language]: words },
          over: game === undefined ? line.over : { ...line.over, [language]: game },
        },
  )
}

/** The game's own words again, in every language. */
const restore = (choice: ScriptChoice, id: string): ScriptChoice =>
  edited(choice, id, (line) => ({ ...line, words: {}, over: {} }))

const leaveOut = (choice: ScriptChoice, id: string, isOut: boolean): ScriptChoice =>
  edited(choice, id, (line) => ({ ...line, isOut }))

const settle = (choice: ScriptChoice): ScriptChoice => ({ ...choice, settled: true })

export const Script = {
  none: NONE,
  stored: scriptChoice,
  saved,
  linesOf,
  write,
  restore,
  leaveOut,
  settle,
} as const
