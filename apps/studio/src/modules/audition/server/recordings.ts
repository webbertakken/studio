// Lines as they were said again (docs/specs/010-audition/audition.md, Money): every call is written down with its
// characters before it is made, and no call is made past the ceiling.
import { and, asc, eq, sql } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import type { Recording } from '../../../shared/audition/auditionApi'
import { auditionRecording } from './schema'

/**
 * The characters the studio may have said in all, by the word of its owner. Only his word raises it.
 */
export const CHARACTERS_MOST = 4_533

type Row = typeof auditionRecording.$inferSelect
type Reservation = Pick<
  Row,
  | 'id'
  | 'gameId'
  | 'lineId'
  | 'language'
  | 'words'
  | 'said'
  | 'voice'
  | 'model'
  | 'madeBy'
  | 'madeAt'
>

const recordingOf = ({ id, lineId, language, words, file }: Row): readonly Recording[] =>
  file === null ? [] : [{ id, line: lineId, language, words, file }]

const spent = sql<number>`(SELECT COALESCE(SUM(${auditionRecording.characters}), 0) FROM ${auditionRecording})`

const left = async (db: Database): Promise<number> => {
  const [row] = await db.select({ spent }).from(sql`(SELECT 1)`)
  return Math.max(0, CHARACTERS_MOST - (row?.spent ?? 0))
}

/** Every line of a game that was said again, in the order it was. */
const read = async (db: Database, gameId: string): Promise<readonly Recording[]> => {
  const rows = await db
    .select()
    .from(auditionRecording)
    .where(and(eq(auditionRecording.gameId, gameId), eq(auditionRecording.state, 'said')))
    .orderBy(asc(auditionRecording.madeAt), asc(auditionRecording.id))
  return rows.flatMap(recordingOf)
}

/** The call by its id, whatever became of it. */
const call = async (db: Database, gameId: string, id: string): Promise<Row | null> =>
  (await db
    .select()
    .from(auditionRecording)
    .where(and(eq(auditionRecording.gameId, gameId), eq(auditionRecording.id, id)))
    .get()) ?? null

/** Writes a call down with its characters, in one statement with the look at the ceiling; false when it is not to be made. */
const reserve = async (db: Database, asked: Reservation): Promise<boolean> => {
  const { id, gameId, lineId, language, words, said, voice, model, madeBy, madeAt } = asked
  const characters = said.length
  const done = await db.run(sql`
    INSERT INTO auditionRecording
      (id, gameId, lineId, language, words, said, voice, model, characters, state, madeBy, madeAt)
    SELECT ${id}, ${gameId}, ${lineId}, ${language}, ${words}, ${said}, ${voice}, ${model}, ${characters}, 'saying',
      ${madeBy}, ${madeAt.getTime()}
    WHERE (SELECT COALESCE(SUM(characters), 0) FROM auditionRecording) + ${characters} <= ${CHARACTERS_MOST}
    ON CONFLICT (id) DO NOTHING
  `)
  return done.meta.changes === 1
}

const settle = async (
  db: Database,
  id: string,
  became: Pick<Row, 'state' | 'file'> & { readonly characters?: number },
): Promise<void> => {
  await db.update(auditionRecording).set(became).where(eq(auditionRecording.id, id))
}

export const Recordings = { left, read, call, reserve, settle } as const
