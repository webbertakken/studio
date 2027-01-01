// What of a game's lines is ready for the game (docs/specs/011-games/games.md, The stock and the bell). It is read every
// few minutes, so it reads marks and words alone: never an item as it was told, nor a parcel.
import { and, asc, eq } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import type { Stock } from '../../../shared/games/gamesApi'
import { sha256Hex } from '../../../shared/kernel'
import { Answers } from './answers'
import type { GameRow } from './doors'
import { linesOf } from './lines'
import { OwnerVerdicts } from './ownerVerdicts'
import type { LineOf } from './parcels'
import { gameParcel } from './schema'

const standing = async (db: Database, of: LineOf): Promise<Stock['items']> => {
  const [rows, words, answers] = await Promise.all([
    db
      .select({ item: gameParcel.item, mark: gameParcel.mark })
      .from(gameParcel)
      .where(and(eq(gameParcel.gameId, of.gameId), eq(gameParcel.line, of.line)))
      .orderBy(asc(gameParcel.item)),
    OwnerVerdicts.ofLine(db, of),
    Answers.ofLine(db, of),
  ])
  return rows.map(({ item, mark }) => ({
    item,
    mark,
    word: words.get(item) ?? null,
    answer: answers.get(item) ?? null,
  }))
}

/** A line that the game told, or the refusal: a line that nobody knows is no empty stock. */
const lineOf = (game: GameRow, line: string): LineOf =>
  linesOf(game).some(({ id }) => id === line)
    ? { gameId: game.id, line }
    : refuse(404, 'not_found', `This game has told of no line ${line}`)

const read = async (db: Database, game: GameRow, line: string): Promise<Stock> => {
  const items = await standing(db, lineOf(game, line))
  return { revision: await sha256Hex(JSON.stringify(items)), items }
}

/** Everything that stands for a game, as one text to compare. */
const everything = async (db: Database, game: GameRow): Promise<string> =>
  JSON.stringify(
    await Promise.all(linesOf(game).map(({ id }) => standing(db, { gameId: game.id, line: id }))),
  )

export const Stocks = { lineOf, read, everything } as const
