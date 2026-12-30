// What was done with the narrator's lines of a game (docs/specs/010-audition/audition.md, Narration): kept by moment, as
// its sounds are, and handed back to the game once it is settled.
import { and, asc, eq } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import type { ChosenScript, SettledScript } from '../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../shared/audition/cueSheet'
import { type EditedLine, Script, type ScriptChoice } from '../../../shared/audition/scriptChoice'
import { parseStored } from '../../../shared/storedJson'
import { auditionScript } from './schema'
import { takesChoice } from './storedChoice'

type Row = typeof auditionScript.$inferSelect

const choiceOf = ({ lines, settled }: Pick<Row, 'lines' | 'settled'>): ScriptChoice =>
  Script.stored.parse({ lines: parseStored(lines), settled })

const read = async (db: Database, gameId: string): Promise<Record<string, ChosenScript>> => {
  const rows = await db.select().from(auditionScript).where(eq(auditionScript.gameId, gameId))
  return Object.fromEntries(
    rows.map((row) => [row.momentId, { ...choiceOf(row), revision: row.revision }]),
  )
}

/** Keeps what was done on `revision`; what was done on an older one is refused, so that nobody's work is lost. */
const choose = async (
  db: Database,
  { gameId, momentId, changedBy }: { gameId: string; momentId: string; changedBy: string },
  { choice, revision }: { readonly choice: ScriptChoice; readonly revision: number },
  now: Date,
): Promise<number> => {
  const kept = {
    lines: JSON.stringify(choice.lines),
    settled: choice.settled,
    revision: revision + 1,
    changedBy,
    changedAt: now,
  }
  const [row] = await db
    .insert(auditionScript)
    .values({ gameId, momentId, ...kept })
    .onConflictDoUpdate({
      target: [auditionScript.gameId, auditionScript.momentId],
      set: kept,
      setWhere: takesChoice(
        auditionScript.revision,
        revision,
        and(eq(auditionScript.lines, kept.lines), eq(auditionScript.settled, kept.settled)),
      ),
    })
    .returning({ revision: auditionScript.revision })
  return row?.revision ?? refuse(409, 'conflict', 'Somebody wrote here since; look again')
}

/** The settled lines, whole: every moment with what it is to say from now on, in every language. */
const settled = async (
  db: Database,
  gameId: string,
  sheet: CueSheet | null,
): Promise<readonly SettledScript[]> => {
  const rows = await db
    .select()
    .from(auditionScript)
    .where(and(eq(auditionScript.gameId, gameId), eq(auditionScript.settled, true)))
    .orderBy(asc(auditionScript.momentId))
  return rows.flatMap((row) => {
    const moment = sheet?.moments.find((one) => one.id === row.momentId)
    if (moment === undefined) return []
    return [
      {
        moment: row.momentId,
        settledAt: row.changedAt.toISOString(),
        lines: Script.linesOf(moment, choiceOf(row)).map(
          ({ id, words, written, isAdded, isOut, voices }) => ({
            id,
            words,
            written,
            isAdded,
            isOut,
            said: Object.keys(voices),
          }),
        ),
      },
    ]
  })
}

/** The file a settled line is said in, or null when it was not said again. */
const voiceAt = async (
  db: Database,
  gameId: string,
  sheet: CueSheet | null,
  { moment: momentId, line, language }: Readonly<Record<'moment' | 'line' | 'language', string>>,
): Promise<string | null> => {
  const row = await db
    .select()
    .from(auditionScript)
    .where(and(at(gameId, momentId), eq(auditionScript.settled, true)))
    .get()
  const moment = sheet?.moments.find((one) => one.id === momentId)
  if (row === undefined || moment === undefined) return null
  const standing = Script.linesOf(moment, choiceOf(row)).find((one) => one.id === line)
  return standing === undefined || standing.isOut ? null : (standing.voices[language] ?? null)
}

type Statement = BatchItem<'sqlite'>
type Carried = {
  readonly renamed: readonly { readonly from: string; readonly to: string }[]
  /** Moments that begin with a copy of what others held. */
  readonly copied: readonly { readonly from: readonly string[]; readonly to: string }[]
}

const at = (gameId: string, momentId: string) =>
  and(eq(auditionScript.gameId, gameId), eq(auditionScript.momentId, momentId))

/** The lines of moments that became one: each line once, as the first of them had it. */
const joinedLines = (rows: readonly Row[]): readonly EditedLine[] => [
  ...new Map(
    rows
      .flatMap((row) => choiceOf(row).lines)
      .toReversed()
      .map((line) => [line.id, line]),
  ).values(),
]

/** The statements that let what was written follow its moments, to run in one batch with the new sheet. */
const carry = async (
  db: Database,
  gameId: string,
  { renamed, copied }: Carried,
  now: Date,
): Promise<readonly Statement[]> => {
  if (renamed.length === 0 && copied.length === 0) return []
  const rows = await db.select().from(auditionScript).where(eq(auditionScript.gameId, gameId))
  const rowAt = (momentId: string) => rows.filter((one) => one.momentId === momentId)
  return [
    ...renamed
      .filter(({ from }) => rowAt(from).length > 0)
      .flatMap(({ from, to }) => [
        db.delete(auditionScript).where(at(gameId, to)),
        db.update(auditionScript).set({ momentId: to }).where(at(gameId, from)),
      ]),
    ...copied.flatMap(({ from, to }) => {
      const held = from.flatMap(rowAt)
      const [first] = held
      if (first === undefined) return []
      const arrived = {
        ...first,
        lines: JSON.stringify(joinedLines(held)),
        momentId: to,
        settled: false,
        revision: 1,
        changedAt: now,
      }
      return [
        db
          .insert(auditionScript)
          .values(arrived)
          .onConflictDoUpdate({
            target: [auditionScript.gameId, auditionScript.momentId],
            set: arrived,
          }),
      ]
    }),
  ]
}

export const Scripts = { read, choose, settled, voiceAt, carry } as const
