import { z } from 'zod'
import { type Moment, SheetFields, type SpokenLine } from './cueSheet'
import { FILE_NAME } from './soundChoice'

/**
 * What a person did with the lines of a moment (docs/specs/010-audition/audition.md, Narration): words written anew, lines
 * that are never said, and lines the game does not have yet. The game's own lines stay on its sheet; only what differs
 * stands here, so that a line the game writes anew is seen.
 */

/** The most lines one moment holds: the game's own and those that were added. */
export const LINES_MOST = 40

const spoken = z.record(SheetFields.language, SheetFields.words)

/** A line as it was said again, and the words it says. */
const saidAgain = z.strictObject({
  file: z.string().regex(FILE_NAME, 'must be a file by its hash'),
  words: SheetFields.words,
})

const editedLine = z.strictObject({
  id: SheetFields.id,
  /** What was written here, by language. */
  words: spoken.default({}),
  /** What the game said as those words were written. */
  over: spoken.default({}),
  /** The recording that was chosen here, by language; it counts while the line has its words. */
  voices: z.record(SheetFields.language, saidAgain).default({}),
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
export type SaidAgain = z.infer<typeof saidAgain>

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
  /** The files of the recordings that were chosen here for the words as they stand, by language. */
  readonly voices: Words
  /** What the line was called before. */
  readonly was: readonly string[]
}

const NONE: ScriptChoice = { lines: [], settled: false }

const without = <Value>(
  values: Readonly<Record<string, Value>>,
  language: string,
): Record<string, Value> =>
  Object.fromEntries(Object.entries(values).filter(([one]) => one !== language))

const standing = (line: SpokenLine | null, edit: EditedLine | undefined, id: string) => {
  const today: Words = line?.words ?? {}
  const own: Words = edit?.words ?? {}
  const words: Words = { ...today, ...own }
  return {
    id,
    words,
    today,
    isAdded: line === null,
    isOut: edit?.isOut ?? false,
    written: Object.keys(own),
    alsoTheirs: Object.keys(own).filter(
      (language) => line !== null && (edit?.over[language] ?? '') !== (today[language] ?? ''),
    ),
    now: line?.now ?? {},
    voices: Object.fromEntries(
      Object.entries(edit?.voices ?? {}).flatMap(([language, voice]) =>
        voice.words === words[language] ? [[language, voice.file]] : [],
      ),
    ),
    was: line?.was ?? [],
  }
}

/** The recording a line is heard by: the one that was chosen, else today's while the line has its words. */
const voiceOf = (
  { voices, written, now }: Pick<StandingLine, 'voices' | 'written' | 'now'>,
  language: string,
): { readonly file: string; readonly isToday: boolean } | null => {
  const chosen = voices[language]
  if (chosen !== undefined) return { file: chosen, isToday: false }
  const today = now[language]
  return today === undefined || written.includes(language) ? null : { file: today, isToday: true }
}

/** The lines of a moment as they are to be said: the game's own in its order, then those that were added. */
const linesOf = (
  { narration }: Pick<Moment, 'narration'>,
  { lines }: ScriptChoice,
): readonly StandingLine[] => {
  const own = narration?.lines ?? []
  const editOf = ({ id, was = [] }: SpokenLine) =>
    lines.find((one) => one.id === id) ?? lines.find((one) => was.includes(one.id))
  return [
    ...own.map((line) => standing(line, editOf(line), line.id)),
    ...lines
      .filter(({ id, isAdded }) => isAdded && own.every((one) => one.id !== id))
      .map((edit) => standing(null, edit, edit.id)),
  ]
}

const isBare = ({ words, voices, isOut }: EditedLine): boolean =>
  Object.keys(words).length === 0 && Object.keys(voices).length === 0 && !isOut

type Edited = Pick<StandingLine, 'id' | 'today' | 'isAdded' | 'was'>

/** Changes one line; a line of the game that nothing is left of is as the game has it. */
const edited = (
  choice: ScriptChoice,
  { id, was }: Pick<Edited, 'id' | 'was'>,
  change: (line: EditedLine) => EditedLine,
): ScriptChoice => {
  const known =
    choice.lines.find((one) => one.id === id) ?? choice.lines.find((one) => was.includes(one.id))
  const line = change(
    known === undefined
      ? { id, words: {}, over: {}, voices: {}, isAdded: false, isOut: false }
      : { ...known, id },
  )
  const lines =
    known === undefined
      ? [...choice.lines, line]
      : choice.lines.map((one) => (one === known ? line : one))
  return { lines: lines.filter((one) => !isBare(one)), settled: false }
}

/** Writes a line anew in one language. The game's own words written again, or no words, are no change. */
const write = (
  choice: ScriptChoice,
  standingLine: Edited,
  language: string,
  text: string,
): ScriptChoice => {
  const { today, isAdded } = standingLine
  const words = text.trim()
  const game = today[language]
  return edited(choice, standingLine, (line) =>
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

/** Takes a recording, and its words with it. A voice for the words as they stand leaves a settled moment settled. */
const take = (
  choice: ScriptChoice,
  line: Edited & Pick<StandingLine, 'words'>,
  language: string,
  { file, words }: SaidAgain,
): ScriptChoice => ({
  ...edited(write(choice, line, language, words), line, (one) => ({
    ...one,
    isAdded: line.isAdded,
    voices: { ...one.voices, [language]: { file, words } },
  })),
  settled: choice.settled && line.words[language] === words,
})

/** The game's own line in one language again: its words, and today's recording of them. */
const takeToday = (choice: ScriptChoice, line: Edited, language: string): ScriptChoice =>
  edited(choice, line, (one) => ({
    ...one,
    words: without(one.words, language),
    over: without(one.over, language),
    voices: without(one.voices, language),
  }))

/** The game's own words and recordings again, in every language. */
const restore = (choice: ScriptChoice, line: Pick<Edited, 'id' | 'was'>): ScriptChoice =>
  edited(choice, line, (one) => ({ ...one, words: {}, over: {}, voices: {} }))

const leaveOut = (
  choice: ScriptChoice,
  line: Pick<Edited, 'id' | 'was'>,
  isOut: boolean,
): ScriptChoice => edited(choice, line, (one) => ({ ...one, isOut }))

const settle = (choice: ScriptChoice): ScriptChoice => ({ ...choice, settled: true })

export const Script = {
  none: NONE,
  stored: scriptChoice,
  saved,
  linesOf,
  voiceOf,
  write,
  take,
  takeToday,
  restore,
  leaveOut,
  settle,
} as const
