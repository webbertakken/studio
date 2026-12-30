import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { Database } from '../../../../server/db/database'
import { refuse } from '../../../../server/errors'
import type { SoundBrief } from '../../../../shared/casting/soundBrief'
import {
  type Refusal,
  REFUSED_FOR,
  type RefusedFor,
  refusedFor,
  type Wish,
} from '../../../../shared/casting/steering'
import { telemetry } from '../../../../shared/telemetry'
import { auditionTake } from '../schema'
import { auditionCasting, auditionRefusal, auditionWish } from './schema'

/** Wishes and refusals of a game (docs/specs/010-audition/castings.md, Steering): what the next brief is told. */

type Place = { readonly gameId: string; readonly momentId: string; readonly file: string }

const wishes = async (db: Database, gameId: string): Promise<readonly Wish[]> =>
  (
    await db
      .select()
      .from(auditionWish)
      .where(eq(auditionWish.gameId, gameId))
      .orderBy(asc(auditionWish.madeAt), asc(auditionWish.id))
  ).map(({ id, words, momentId, madeAt }) => ({
    id,
    words,
    moment: momentId,
    madeAt: madeAt.toISOString(),
  }))

const addWish = async (
  db: Database,
  { gameId, madeBy }: { readonly gameId: string; readonly madeBy: string },
  { words, moment }: Pick<Wish, 'words' | 'moment'>,
  now: Date,
): Promise<Wish> => {
  const id = crypto.randomUUID()
  await db.insert(auditionWish).values({ id, gameId, momentId: moment, words, madeBy, madeAt: now })
  telemetry.trace('audition', 'a wish was made', { game: gameId, isOfGame: moment === null })
  return { id, words, moment, madeAt: now.toISOString() }
}

const takeBack = async (db: Database, gameId: string, id: string): Promise<boolean> => {
  const gone = await db
    .delete(auditionWish)
    .where(and(eq(auditionWish.id, id), eq(auditionWish.gameId, gameId)))
    .returning({ id: auditionWish.id })
  return gone.length > 0
}

const at = ({ gameId, momentId, file }: Place) =>
  and(
    eq(auditionRefusal.gameId, gameId),
    eq(auditionRefusal.momentId, momentId),
    eq(auditionRefusal.file, file),
  )

const refusals = async (
  db: Database,
  gameId: string,
  momentId?: string,
): Promise<readonly Refusal[]> =>
  (
    await db
      .select()
      .from(auditionRefusal)
      .where(
        and(
          eq(auditionRefusal.gameId, gameId),
          ...(momentId === undefined ? [] : [eq(auditionRefusal.momentId, momentId)]),
        ),
      )
      .orderBy(asc(auditionRefusal.refusedAt), asc(auditionRefusal.id))
  ).map((row) => ({
    moment: row.momentId,
    file: row.file,
    name: row.name,
    why: refusedFor.nullable().catch(null).parse(row.why),
  }))

/** Turns a sound of a moment down; again, it only says why anew. */
const refuseTake = async (
  db: Database,
  place: Place,
  { why, refusedBy }: { readonly why: RefusedFor | null; readonly refusedBy: string },
  now: Date,
): Promise<void> => {
  const { gameId, momentId, file } = place
  const found = await db
    .select({ name: auditionTake.name })
    .from(auditionTake)
    .where(
      and(
        eq(auditionTake.gameId, gameId),
        eq(auditionTake.momentId, momentId),
        eq(auditionTake.file, file),
      ),
    )
    .get()
  const made = found ?? refuse(404, 'not_found', 'This sound was never made for the moment')
  const row = { gameId, momentId, file, name: made.name, why, refusedBy, refusedAt: now }
  await db.batch([
    db.delete(auditionRefusal).where(at(place)),
    db.insert(auditionRefusal).values({ id: crypto.randomUUID(), ...row }),
  ])
  telemetry.trace('audition', 'a sound was refused', { game: gameId, why })
}

const forgive = async (db: Database, place: Place): Promise<void> => {
  await db.delete(auditionRefusal).where(at(place))
}

/** What the brief of a moment is told of them: the wishes of the game, then its own. */
const sinceOf = (
  momentId: string,
  said: { readonly wishes: readonly Wish[]; readonly refusals: readonly Refusal[] },
): Pick<SoundBrief, 'wishes' | 'refused'> => ({
  wishes: [
    ...said.wishes.filter(({ moment }) => moment === null),
    ...said.wishes.filter(({ moment }) => moment === momentId),
  ].map(({ words }) => words),
  refused: said.refusals
    .filter(({ moment }) => moment === momentId)
    .map(({ name, why }) => ({ name, why: why === null ? 'not this one' : REFUSED_FOR[why] })),
})

/** Renames moments in one statement, so that two may trade names. */
const renamed = (momentId: SQLiteColumn, names: string): SQL =>
  sql`(SELECT value FROM json_each(${names}) WHERE key = ${momentId})`

const among = (momentId: SQLiteColumn, names: string): SQL =>
  sql`${momentId} IN (SELECT key FROM json_each(${names}))`

/** The statements that have castings, wishes and refusals of a game follow its moments to their new names. */
const follow = (db: Database, gameId: string, to: Readonly<Record<string, string>>) => {
  const names = JSON.stringify(to)
  return [
    db
      .update(auditionCasting)
      .set({ momentId: renamed(auditionCasting.momentId, names) })
      .where(and(eq(auditionCasting.gameId, gameId), among(auditionCasting.momentId, names))),
    db
      .update(auditionWish)
      .set({ momentId: renamed(auditionWish.momentId, names) })
      .where(and(eq(auditionWish.gameId, gameId), among(auditionWish.momentId, names))),
    db
      .update(auditionRefusal)
      .set({ momentId: renamed(auditionRefusal.momentId, names) })
      .where(and(eq(auditionRefusal.gameId, gameId), among(auditionRefusal.momentId, names))),
  ]
}

/** The statements that give the wishes of a split moment to another of its halves as well. */
const share = (db: Database, gameId: string, from: string, to: string) =>
  db.insert(auditionWish).select(
    sql`SELECT lower(hex(randomblob(16))), gameId, ${to}, words, madeBy, madeAt FROM auditionWish
      WHERE gameId = ${gameId} AND momentId = ${from}`,
  )

export const Steering = {
  wishes,
  addWish,
  takeBack,
  refusals,
  refuseTake,
  forgive,
  sinceOf,
  follow,
  share,
} as const
