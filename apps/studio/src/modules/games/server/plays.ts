// What there is to play next (docs/specs/011-games/games.md, What a person can play): the newest that the reader has not
// judged as it stands now.
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { type Plays as Counted, type Rating, RATINGS } from '../../../shared/games/gamesApi'
import { gameWord } from './schema'

type Playable = {
  readonly item: string
  /** Since when it is as it is. */
  readonly at: string
  /** When the reader judged it last, here or before the studio heard them; null for never. */
  readonly judgedAt: number | null
  readonly rating: Rating | null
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

/** How many are ready for the reader, and how those were rated that they judged as they stand. */
export const countPlays = (all: readonly Playable[]): Counted => {
  const judged = all.filter(isJudged)
  const rated = (rating: Rating) => judged.filter((one) => one.rating === rating).length
  return {
    ready: all.length - judged.length,
    judged: judged.length,
    rated: { good: rated('good'), 'so-so': rated('so-so'), bad: rated('bad') },
  }
}

/** The rating in words that were said before the studio heard them. */
const ratingIn = (words: string | null): Rating | null =>
  RATINGS.find((one) => one === words?.toLowerCase()) ?? null

type Asked = { readonly gameId: string; readonly line: string }

/** Every item of a line that can be played, and when `reader` judged it. */
const all = async (
  db: Database,
  reader: string,
  { gameId, line }: Asked,
): Promise<readonly Playable[]> => {
  const [told, judged] = await Promise.all([
    db.all<{ item: string; at: string; heardAt: string | null; heard: string | null }>(sql`
      SELECT gameItem.item AS item, json_extract(one.value, '$.play.at') AS at,
        json_extract(one.value, '$.heard.at') AS heardAt,
        json_extract(one.value, '$.heard.words') AS heard
      FROM gameItem, json_each(gameItem.told, '$.results') AS one
      WHERE gameItem.gameId = ${gameId} AND gameItem.line = ${line}
        AND json_extract(one.value, '$.play.at') IS NOT NULL`),
    db
      .select({
        item: gameWord.item,
        at: sql<number>`max(${gameWord.saidAt})`,
        // SQLite takes it from the row that holds the newest.
        rating: gameWord.rating,
      })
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
  const said = new Map(judged.map((one) => [one.item, one]))
  return told.map(({ item, at, heardAt, heard }) => {
    const last = said.get(item)
    if (last) return { item, at, judgedAt: last.at, rating: last.rating }
    return heardAt === null
      ? { item, at, judgedAt: null, rating: null }
      : { item, at, judgedAt: Date.parse(heardAt), rating: ratingIn(heard) }
  })
}

const next = async (db: Database, reader: string, asked: Asked, after: string | null) =>
  playAfter(await all(db, reader, asked), after)

const count = async (db: Database, reader: string, asked: Asked): Promise<Counted> =>
  countPlays(await all(db, reader, asked))

export const Plays = { next, count } as const
