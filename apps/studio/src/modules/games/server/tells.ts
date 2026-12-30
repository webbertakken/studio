// What a game tells of its lines and items (docs/specs/011-games/games.md, The game's half). What it tells is what stands:
// the studio keeps it as it came, and makes nothing up beside it.
import { and, desc, eq, lt, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import {
  type Cursor,
  type Item,
  type Line,
  toldGame,
  type toldGames,
  type ToldItem,
  toldItem,
  type toldItems,
} from '../../../shared/games/gamesApi'
import { DAY_MS } from '../../../shared/kernel'
import { parseStored } from '../../../shared/storedJson'
import { telemetry } from '../../../shared/telemetry'
import type { GameRow, HouseRow } from './doors'
import { ItemFiles } from './files'
import { gameHouse, gameItem, houseGame } from './schema'
import { Words } from './words'

export const linesOf = ({ lines }: Pick<GameRow, 'lines'>): readonly Line[] =>
  toldGame.shape.lines.parse(parseStored(lines))

/** Keeps the games of a house as they are told; one that is not named stays as it is. */
const games = async (
  db: Database,
  house: HouseRow,
  told: z.infer<typeof toldGames>['games'],
  now: Date,
): Promise<void> => {
  const kept = told.map(({ id, name, lines, agents, sheet }) => {
    const values = {
      name,
      lines: JSON.stringify(lines),
      agents,
      sheet: sheet ?? null,
      toldAt: now,
    }
    return db
      .insert(houseGame)
      .values({ id: crypto.randomUUID(), houseId: house.id, slug: id, ...values })
      .onConflictDoUpdate({ target: [houseGame.houseId, houseGame.slug], set: values })
  })
  await db.batch([
    db.update(gameHouse).set({ heardAt: now }).where(eq(gameHouse.id, house.id)),
    ...kept,
  ])
  telemetry.trace('games', 'games were told', { house: house.id, games: told.length })
}

const filesIn = ({ results }: ToldItem): readonly string[] =>
  results.flatMap(({ pictures = [], places = [] }) => [
    ...pictures.map((one) => one.file),
    ...places.flatMap((place) => place.takes.map((one) => one.file)),
  ])

/** What of an item does not hold together, in words. */
const faultsOf = (line: Line, { id, results }: ToldItem): readonly string[] =>
  results.flatMap(({ stop, places = [] }) => [
    ...(line.stops.some((one) => one.id === stop) ? [] : [`${id}: the line has no stop ${stop}`]),
    ...places.flatMap(({ id: place, takes, stands }) =>
      stands === null || takes.some((take) => take.id === stands)
        ? []
        : [`${id}: ${place} has no take ${stands}`],
    ),
  ])

const missingOf = async (bucket: R2Bucket, game: GameRow, files: readonly string[]) => {
  const there = await ItemFiles.namesOf(bucket, game.id)
  return [...new Set(files)].filter((one) => !there.has(one))
}

/** Keeps items of a line, all or nothing; refuses one whose pictures are not there yet. */
const items = async (
  { db, bucket }: { readonly db: Database; readonly bucket: R2Bucket },
  game: GameRow,
  told: z.infer<typeof toldItems>,
  now: Date,
): Promise<void> => {
  const line =
    linesOf(game).find((one) => one.id === told.line) ??
    refuse(422, 'bad_request', `This game has told of no line ${told.line}`)
  const faults = told.items.flatMap((one) => faultsOf(line, one))
  if (faults.length > 0) refuse(422, 'bad_request', faults.join('\n'))
  const missing = await missingOf(bucket, game, told.items.flatMap(filesIn))
  if (missing.length > 0)
    refuse(409, 'files_missing', `Send these files first:\n${missing.join('\n')}`)
  const at = (item: string) =>
    and(eq(gameItem.gameId, game.id), eq(gameItem.line, line.id), eq(gameItem.item, item))
  await db.batch([
    db.update(houseGame).set({ toldAt: now }).where(eq(houseGame.id, game.id)),
    ...told.items.map((one) => {
      const kept = { told: JSON.stringify(one), at: new Date(one.at) }
      return db
        .insert(gameItem)
        .values({ gameId: game.id, line: line.id, item: one.id, ...kept })
        .onConflictDoUpdate({
          target: [gameItem.gameId, gameItem.line, gameItem.item],
          set: kept,
        })
    }),
    ...(told.gone ?? []).map((id) => db.delete(gameItem).where(at(id))),
  ])
  telemetry.trace('games', 'items were told', {
    game: game.id,
    line: line.id,
    items: told.items.length,
    gone: told.gone?.length ?? 0,
  })
}

/** An item as it was told; null for one that no longer reads, which is said in the log. */
const read = (row: typeof gameItem.$inferSelect): ToldItem | null => {
  const reading = toldItem.safeParse(parseStored(row.told))
  if (reading.success) return reading.data
  telemetry.incident('games', 'a stored item does not read', { game: row.gameId, item: row.item })
  return null
}

const one = async (
  db: Database,
  gameId: string,
  line: string,
  item: string,
): Promise<ToldItem | null> => {
  const row = await db
    .select()
    .from(gameItem)
    .where(and(eq(gameItem.gameId, gameId), eq(gameItem.line, line), eq(gameItem.item, item)))
    .get()
  return row === undefined ? null : read(row)
}

/** Where a page of items ends: the instant and the name of its last one. */
export type After = { readonly at: Date; readonly item: string }

const newestOf = (
  db: Database,
  { gameId, line, most, after }: { gameId: string; line: string; most: number; after?: After },
) =>
  db
    .select()
    .from(gameItem)
    .where(
      and(
        eq(gameItem.gameId, gameId),
        eq(gameItem.line, line),
        after &&
          or(
            lt(gameItem.at, after.at),
            and(eq(gameItem.at, after.at), sql`${gameItem.item} > ${after.item}`),
          ),
      ),
    )
    .orderBy(desc(gameItem.at), gameItem.item)
    .limit(most + 1)

type Asked = { readonly gameId: string; readonly line: string }
export type Shown = Asked & { readonly items: readonly Item[]; readonly older: Cursor | null }

/** The newest items of each line asked for, with what was said of them to `reader`. */
const newest = async (
  db: Database,
  reader: string,
  lines: readonly Asked[],
  { most, after }: { readonly most: number; readonly after?: After },
): Promise<readonly Shown[]> => {
  const [first, ...rest] = lines.map((asked) =>
    newestOf(db, { ...asked, most, ...(after && { after }) }),
  )
  if (first === undefined) return []
  const pages = await db.batch([first, ...rest])
  const said = await Words.of(db, reader, pages.flat())
  return lines.map((asked, index) => {
    const page = pages[index] ?? []
    const last = page.length > most ? page[most - 1] : undefined
    return {
      ...asked,
      older: last ? { at: last.at.toISOString(), item: last.item } : null,
      items: page.slice(0, most).flatMap((row) => {
        const told = read(row)
        return told ? [{ ...told, line: row.line, said: [...said(row)] }] : []
      }),
    }
  })
}

/** The same lines, with one more item in the line it is of, when it lies further back: the one that stands open, so that
 *  it does not leave the page as newer ones come. */
const withItem = async (
  db: Database,
  reader: string,
  lines: readonly Shown[],
  { game, ...asked }: { readonly game: string; readonly line: string; readonly item: string },
): Promise<readonly Shown[]> => {
  const at = lines.find((each) => each.gameId === game && each.line === asked.line)
  if (!at || at.items.some((each) => each.id === asked.item)) return lines
  const told = await one(db, at.gameId, at.line, asked.item)
  if (!told) return lines
  const said = await Words.of(db, reader, [{ gameId: at.gameId, ...asked }])
  const found = { ...told, line: at.line, said: [...said({ gameId: at.gameId, ...asked })] }
  return lines.map((each) => (each === at ? { ...at, items: [...at.items, found] } : each))
}

const NAMED_FILE = /[0-9a-f]{64}\.[a-z0-9]{2,5}/g

/** Takes away the files that no item names any more; one that came today may still be waiting for its item. */
const clearFiles = async (db: Database, bucket: R2Bucket, now: Date): Promise<number> => {
  const every = await db.select({ id: houseGame.id }).from(houseGame)
  let cleared = 0
  for (const { id } of every) {
    const files = await ItemFiles.list(bucket, id)
    if (files.size === 0) continue
    const told = await db
      .select({ told: gameItem.told })
      .from(gameItem)
      .where(eq(gameItem.gameId, id))
    const named = new Set(told.flatMap((row) => row.told.match(NAMED_FILE) ?? []))
    const old = [...files].flatMap(([name, came]) =>
      named.has(name) || now.getTime() - came.getTime() < DAY_MS ? [] : [name],
    )
    for (let from = 0; from < old.length; from += 1000)
      await ItemFiles.remove(bucket, id, old.slice(from, from + 1000))
    cleared += old.length
  }
  return cleared
}

export const Tells = { games, items, missingOf, one, newest, withItem, clearFiles } as const
