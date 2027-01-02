// The lines of a game: those that are told with it, and those that are told by themselves, as two programs may tell one
// game (docs/specs/011-games/games.md, The game's half).
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { type Line, LINES_MOST, toldGame, toldLine } from '../../../shared/games/gamesApi'
import { parseStored } from '../../../shared/storedJson'
import { telemetry } from '../../../shared/telemetry'
import { Answers } from './answers'
import type { GameRow } from './doors'
import { gameItem, gameParcel, houseGame } from './schema'

const apartOf = ({ apart }: Pick<GameRow, 'apart'>) =>
  z.record(z.string(), toldLine).parse(parseStored(apart))

/** Every line of a game; one that is told by itself stands in the stead of one by its id that is told with the game. */
export const linesOf = (game: Pick<GameRow, 'lines' | 'apart'>): readonly Line[] => {
  const apart = apartOf(game)
  const together = toldGame.shape.lines.parse(parseStored(game.lines))
  return [...together.filter(({ id }) => !(id in apart)), ...Object.values(apart)]
}

/** Where a line lies among those told by themselves; an id holds no quote. */
const pathOf = (id: string) => `$."${id}"`

const tell = async (db: Database, game: GameRow, line: Line): Promise<void> => {
  const apart = apartOf(game)
  if (!(line.id in apart) && Object.keys(apart).length >= LINES_MOST)
    refuse(422, 'bad_request', `A game tells at most ${LINES_MOST} lines by themselves`)
  await db
    .update(houseGame)
    .set({
      apart: sql`json_set(${houseGame.apart}, ${pathOf(line.id)}, json(${JSON.stringify(line)}))`,
    })
    .where(eq(houseGame.id, game.id))
  telemetry.trace('games', 'a line was told by itself', { game: game.id, line: line.id })
}

/** Takes off a line that was told by itself, with its items, their parcels and what was answered there. */
const remove = async (db: Database, game: GameRow, line: string, now: Date): Promise<void> => {
  if (!(line in apartOf(game))) refuse(404, 'not_found', `No line ${line} was told by itself`)
  await db.batch([
    db
      .update(houseGame)
      .set({ apart: sql`json_remove(${houseGame.apart}, ${pathOf(line)})` })
      .where(eq(houseGame.id, game.id)),
    db.delete(gameItem).where(and(eq(gameItem.gameId, game.id), eq(gameItem.line, line))),
    db.delete(gameParcel).where(and(eq(gameParcel.gameId, game.id), eq(gameParcel.line, line))),
    Answers.endedWith(db, { gameId: game.id, line }, 'all', now),
  ])
  telemetry.trace('games', 'a line was taken off', { game: game.id, line })
}

export const Lines = { tell, remove } as const
