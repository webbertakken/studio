// What there is to play next (docs/specs/011-games/games.md, What a person can play): the newest that the reader has not
// judged as it stands now.
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { gameWord } from './schema'

type Playable = {
  readonly item: string
  /** Since when it is as it is. */
  readonly at: string
  /** When the reader judged it last, here or before the studio heard them; null for never. */
  readonly judgedAt: number | null
}

const isJudged = ({ at, judgedAt }: Playable): boolean =>
  judgedAt !== null && judgedAt >= Date.parse(at)

/** The one to play after `after`: on through the older ones, then round from the newest. */
export const playAfter = (all: readonly Playable[], after: string | null): string | null => {
  const newestFirst = all.toSorted(
    (one, other) => Date.parse(other.at) - Date.parse(one.at) || one.item.localeCompare(other.item),
  )
  const here = newestFirst.findIndex(({ item }) => item === after)
  const round = [...newestFirst.slice(here + 1), ...newestFirst.slice(0, Math.max(here, 0))]
  return round.find((one) => !isJudged(one))?.item ?? null
}

type Asked = { readonly gameId: string; readonly line: string }

/** Every item of a line that can be played, and when `reader` judged it. */
const all = async (
  db: Database,
  reader: string,
  { gameId, line }: Asked,
): Promise<readonly Playable[]> => {
  const [told, judged] = await Promise.all([
    db.all<{ item: string; at: string; heardAt: string | null }>(sql`
      SELECT gameItem.item AS item, json_extract(one.value, '$.play.at') AS at,
        json_extract(one.value, '$.heard.at') AS heardAt
      FROM gameItem, json_each(gameItem.told, '$.results') AS one
      WHERE gameItem.gameId = ${gameId} AND gameItem.line = ${line}
        AND json_extract(one.value, '$.play.at') IS NOT NULL`),
    db
      .select({ item: gameWord.item, at: sql<number>`max(${gameWord.saidAt})` })
      .from(gameWord)
      .where(
        and(
          eq(gameWord.gameId, gameId),
          eq(gameWord.line, line),
          eq(gameWord.saidBy, reader),
          eq(gameWord.kind, 'verdict'),
          sql`${gameWord.state} <> 'withdrawn'`,
        ),
      )
      .groupBy(gameWord.item),
  ])
  const judgedAt = new Map(judged.map((one) => [one.item, one.at]))
  return told.map(({ item, at, heardAt }) => ({
    item,
    at,
    judgedAt: judgedAt.get(item) ?? (heardAt === null ? null : Date.parse(heardAt)),
  }))
}

const next = async (db: Database, reader: string, asked: Asked, after: string | null) =>
  playAfter(await all(db, reader, asked), after)

export const Plays = { next } as const
