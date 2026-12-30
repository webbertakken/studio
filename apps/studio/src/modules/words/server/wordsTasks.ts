import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Database } from '../../../server/db/database'
import { MINUTE_MS } from '../../../shared/kernel'
import { wordsTask } from './schema'

/**
 * The words that Claude is asked for, in the database (docs/specs/008-brainstorm/brainstorming.md, Words): a task is put
 * down before Runa hears of it, and its answer is taken once.
 */

export type WordsTask = typeof wordsTask.$inferSelect

export type NewWordsTask = Pick<
  WordsTask,
  'id' | 'uid' | 'call' | 'about' | 'maxCharacters' | 'until'
> & {
  readonly messages: readonly { readonly role: 'system' | 'user'; readonly content: string }[]
}

/** Why a task is not put down. */
export type NotPut = 'tooFast' | 'notYours'

/** What Runa brings: the words, or why there are none. */
export type Brought = Pick<WordsTask, 'answer'> & { readonly state: 'answered' | 'refused' }

/**
 * Puts a task down once, however often it is asked. Claude writes on the plan of the studio's owner, which is his alone
 * to use, so only his are put; `perMinute` is counted in the same statement, so that calls at once count each other.
 */
const put = async (
  db: Database,
  { messages, ...task }: NewWordsTask,
  now: Date,
  perMinute = Number.MAX_SAFE_INTEGER,
): Promise<'put' | NotPut> => {
  const at = now.getTime()
  const since = at - MINUTE_MS
  const written = await db.run(sql`INSERT INTO wordsTask
      (id, uid, call, about, messages, maxCharacters, state, answer, askedAt, until, toldAt, endedAt)
    SELECT ${task.id}, ${task.uid}, ${task.call}, ${task.about}, ${JSON.stringify(messages)}, ${task.maxCharacters},
      'waiting', NULL, ${at}, ${task.until?.getTime() ?? null}, NULL, NULL
    WHERE EXISTS (SELECT 1 FROM user WHERE id = ${task.uid} AND role = 'owner')
      AND (SELECT count(*) FROM wordsTask WHERE uid = ${task.uid} AND askedAt > ${since}) < ${perMinute}
    ON CONFLICT (id) DO NOTHING`)
  if (written.meta.changes === 1) return 'put'
  if ((await read(db, [task.id])).length === 1) return 'put'
  const owner = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, task.uid), eq(user.role, 'owner')))
    .get()
  return owner === undefined ? 'notYours' : 'tooFast'
}

const read = (db: Database, ids: readonly string[]): Promise<readonly WordsTask[]> =>
  db
    .select()
    .from(wordsTask)
    .where(inArray(wordsTask.id, [...ids]))

/** The relay has it: it reaches Runa from there, also when her computer is off for now. */
const told = async (db: Database, id: string, now: Date): Promise<void> => {
  await db.update(wordsTask).set({ toldAt: now }).where(eq(wordsTask.id, id))
}

const isWaitedFor = (now: Date) => or(isNull(wordsTask.until), gt(wordsTask.until, now))

/** Takes what Runa brings, once; why not, when it cannot be taken. */
const bring = async (
  db: Database,
  id: string,
  { state, answer }: Brought,
  now: Date,
): Promise<'taken' | 'unknown' | 'ended' | 'late'> => {
  const [taken] = await db
    .update(wordsTask)
    .set({ state, answer, endedAt: now })
    .where(and(eq(wordsTask.id, id), eq(wordsTask.state, 'waiting'), isWaitedFor(now)))
    .returning({ id: wordsTask.id })
  if (taken !== undefined) return 'taken'
  const [task] = await read(db, [id])
  if (task === undefined) return 'unknown'
  return task.state === 'waiting' ? 'late' : 'ended'
}

/** Those the relay never took and somebody still waits for, the oldest first. */
const untold = (db: Database, now: Date, most: number): Promise<readonly WordsTask[]> =>
  db
    .select()
    .from(wordsTask)
    .where(and(eq(wordsTask.state, 'waiting'), isNull(wordsTask.toldAt), isWaitedFor(now)))
    .orderBy(asc(wordsTask.askedAt))
    .limit(most)

/** Clears what was asked before `before`: whoever asked has its words by then. */
const clearOld = async (db: Database, before: Date): Promise<number> =>
  (await db.delete(wordsTask).where(lt(wordsTask.askedAt, before))).meta.changes

export const WordsTasks = { put, read, told, bring, untold, clearOld } as const
