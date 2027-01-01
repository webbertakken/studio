// What the studio's owner last made of each item of a game (docs/specs/011-games/games.md, Who may see and steer): read
// by the app whose tool is of that game and, in the stock, by the game itself.
import { and, eq, isNotNull, type SQL, sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import type { OwnerVerdicts as Answered, Rating } from '../../../shared/games/gamesApi'
import { telemetry } from '../../../shared/telemetry'
import { noSuchGame } from './doors'
import type { LineOf } from './parcels'
import { gameItem, gameWord, houseGame } from './schema'

/** Whether `appId` has a tool of the game that its house calls `slug`. */
const hasToolOf = (appId: string, slug: string) => sql`EXISTS (
  SELECT 1 FROM connectedApp AS app, json_each(app.manifest, '$.entries') AS entry
  WHERE app.id = ${appId} AND json_extract(entry.value, '$.game') = ${slug})`

/** The game an app reads of: the one house game of that name, when the app has a tool of it. */
const gameOf = async (db: Database, caller: Caller, slug: string): Promise<string> => {
  const found =
    caller.appId === null
      ? []
      : await db
          .select({ id: houseGame.id })
          .from(houseGame)
          .where(and(eq(houseGame.slug, slug), hasToolOf(caller.appId, slug)))
          .limit(2)
  const [only, another] = found
  if (only && !another) return only.id
  telemetry.trace('games', 'the verdicts of a game were not opened', {
    callerKind: caller.kind,
    app: caller.appId,
    games: found.length,
  })
  return noSuchGame()
}

/** Whether what the word was said of was made anew since: what lies there now is the owner's to judge again. The index is
 *  named, as SQLite else takes the key of the table and reads each item whole. */
const isMadeAnew = sql`EXISTS (
  SELECT 1 FROM ${gameItem} INDEXED BY gameItem_since_idx
  WHERE ${gameItem.gameId} = ${gameWord.gameId} AND ${gameItem.line} = ${gameWord.line}
    AND ${gameItem.item} = ${gameWord.item} AND ${gameItem.standsSince} > ${gameWord.saidAt})`

type Verdict = { readonly item: string; readonly rating: Rating; readonly at: string }

/** The newest rating that the owner gave each item in person: not one their agent gave, nor one taken back. */
const among = async (db: Database, where: SQL): Promise<readonly Verdict[]> => {
  const rows = await db
    .select({
      item: gameWord.item,
      // SQLite takes it from the row that holds the newest.
      rating: gameWord.rating,
      at: sql<number>`max(${gameWord.saidAt})`,
    })
    .from(gameWord)
    .innerJoin(user, eq(user.id, gameWord.saidBy))
    .where(
      and(
        where,
        eq(gameWord.kind, 'verdict'),
        eq(user.role, 'owner'),
        eq(gameWord.byAgent, false),
        isNotNull(gameWord.rating),
        sql`${gameWord.state} <> 'withdrawn'`,
        sql`NOT ${isMadeAnew}`,
      ),
    )
    .groupBy(gameWord.item)
  return rows.flatMap(({ item, rating, at }) =>
    rating === null ? [] : [{ item, rating, at: new Date(at).toISOString() }],
  )
}

/** Those of one line, by item. */
const ofLine = async (
  db: Database,
  { gameId, line }: LineOf,
): Promise<ReadonlyMap<string, Omit<Verdict, 'item'>>> => {
  const where = sql`${gameWord.gameId} = ${gameId} AND ${gameWord.line} = ${line}`
  return new Map((await among(db, where)).map(({ item, ...word }) => [item, word]))
}

const read = async (db: Database, caller: Caller, slug: string): Promise<Answered> => ({
  verdicts: [...(await among(db, eq(gameWord.gameId, await gameOf(db, caller, slug))))],
})

export const OwnerVerdicts = { read, ofLine } as const
