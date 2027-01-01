// What the studio's owner last made of each item of a game (docs/specs/011-games/games.md, Who may see and steer): read
// by the app whose tool is of that game, and by nobody else.
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import type { OwnerVerdicts as Answered } from '../../../shared/games/gamesApi'
import { telemetry } from '../../../shared/telemetry'
import { noSuchGame } from './doors'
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

/** Whether what the word was said of was made anew since: what lies there now is the owner's to judge again. */
const isMadeAnew = sql`EXISTS (
  SELECT 1 FROM ${gameItem}, json_each(${gameItem.told}, '$.results') AS one
  WHERE ${gameItem.gameId} = ${gameWord.gameId} AND ${gameItem.line} = ${gameWord.line}
    AND ${gameItem.item} = ${gameWord.item}
    AND unixepoch(json_extract(one.value, '$.play.at')) * 1000 > ${gameWord.saidAt})`

/** The newest rating that the owner gave each item in person: not one their agent gave, nor one taken back. */
const read = async (db: Database, caller: Caller, slug: string): Promise<Answered> => {
  const gameId = await gameOf(db, caller, slug)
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
        eq(gameWord.gameId, gameId),
        eq(gameWord.kind, 'verdict'),
        eq(user.role, 'owner'),
        eq(gameWord.byAgent, false),
        isNotNull(gameWord.rating),
        sql`${gameWord.state} <> 'withdrawn'`,
        sql`NOT ${isMadeAnew}`,
      ),
    )
    .groupBy(gameWord.item)
  return {
    verdicts: rows.flatMap(({ item, rating, at }) =>
      rating === null ? [] : [{ item, rating, at: new Date(at).toISOString() }],
    ),
  }
}

export const OwnerVerdicts = { read } as const
