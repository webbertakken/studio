// What a game tells of its lines and items (docs/specs/011-games/games.md, The game's half). What it tells is what stands:
// the studio keeps it as it came, and makes nothing up beside it.
import { and, desc, eq } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import {
  type Item,
  type Line,
  type SentItem,
  type toldGames,
  type ToldItem,
  toldItem,
  type toldItems,
} from '../../../shared/games/gamesApi'
import { DAY_MS } from '../../../shared/kernel'
import { parseStored } from '../../../shared/storedJson'
import { telemetry } from '../../../shared/telemetry'
import { Answers } from './answers'
import type { GameRow, HouseRow } from './doors'
import { ItemFiles } from './files'
import { linesOf } from './lines'
import { Parcels } from './parcels'
import { gameHouse, gameItem, gameParcel, houseGame } from './schema'
import { Words } from './words'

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

const filesIn = ({ results, parcel }: SentItem): readonly string[] => [
  ...results.flatMap(({ pictures = [], places = [], play }) => [
    ...pictures.map((one) => one.file),
    ...(play?.files ?? []),
    ...places.flatMap((place) => place.takes.map((one) => one.file)),
  ]),
  ...(parcel?.files ?? []),
]

/** Since when what can be played there is as it is: what was said before it was said of something else. */
const standsSince = ({ results }: ToldItem): Date | null => {
  const since = results.flatMap(({ play }) => (play ? [Date.parse(play.at)] : []))
  return since.length === 0 ? null : new Date(Math.max(...since))
}

const keepItem = (db: Database, gameId: string, line: string, sent: SentItem) => {
  const { parcel: _, ...told } = sent
  const kept = {
    told: JSON.stringify(told),
    at: new Date(told.at),
    standsSince: standsSince(told),
    asks: told.results.find(({ asks }) => asks !== undefined)?.stop ?? null,
  }
  return db
    .insert(gameItem)
    .values({ gameId, line, item: told.id, ...kept })
    .onConflictDoUpdate({ target: [gameItem.gameId, gameItem.line, gameItem.item], set: kept })
}

/** What of an item does not hold together, in words. */
const faultsOf = (line: Line, { id, results }: SentItem): readonly string[] => [
  ...(results.filter(({ asks }) => asks !== undefined).length > 1
    ? [`${id}: asks at more than one stop`]
    : []),
  ...results.flatMap(({ stop, places = [] }) => [
    ...(line.stops.some((one) => one.id === stop) ? [] : [`${id}: the line has no stop ${stop}`]),
    ...places.flatMap(({ id: place, takes, stands }) =>
      stands === null || takes.some((take) => take.id === stands)
        ? []
        : [`${id}: ${place} has no take ${stands}`],
    ),
  ]),
]

/** Keeps items of a line, all or nothing; refuses one whose pictures are not there yet. */
const items = async (
  db: Database,
  game: GameRow,
  told: z.infer<typeof toldItems>,
  now: Date,
): Promise<void> => {
  const line =
    linesOf(game).find((one) => one.id === told.line) ??
    refuse(422, 'bad_request', `This game has told of no line ${told.line}`)
  const faults = told.items.flatMap((one) => faultsOf(line, one))
  if (faults.length > 0) refuse(422, 'bad_request', faults.join('\n'))
  const missing = await ItemFiles.missing(db, game.id, told.items.flatMap(filesIn))
  if (missing.length > 0)
    refuse(409, 'files_missing', `Send these files first:\n${missing.join('\n')}`)
  const gone = told.gone ?? []
  const parcels = await Parcels.writes(
    db,
    { gameId: game.id, line: line.id },
    { items: told.items, gone },
  )
  const at = (item: string) =>
    and(eq(gameItem.gameId, game.id), eq(gameItem.line, line.id), eq(gameItem.item, item))
  await db.batch([
    db.update(houseGame).set({ toldAt: now }).where(eq(houseGame.id, game.id)),
    ...told.items.map((one) => keepItem(db, game.id, line.id, one)),
    ...parcels,
    ...gone.map((id) => db.delete(gameItem).where(at(id))),
    Answers.endedWith(db, { gameId: game.id, line: line.id }, gone, now),
  ])
  telemetry.trace('games', 'items were told', {
    game: game.id,
    line: line.id,
    items: told.items.length,
    gone: gone.length,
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

const newestOf = (
  db: Database,
  { gameId, line }: { readonly gameId: string; readonly line: string },
  most: number,
) =>
  db
    .select()
    .from(gameItem)
    .where(and(eq(gameItem.gameId, gameId), eq(gameItem.line, line)))
    .orderBy(desc(gameItem.at), gameItem.item)
    .limit(most + 1)

type Asked = { readonly gameId: string; readonly line: string }
export type Shown = Asked & { readonly items: readonly Item[]; readonly more: boolean }

/** The newest items of each line asked for, with what was said of them to `reader`. */
const newest = async (
  db: Database,
  reader: string,
  lines: readonly Asked[],
  most: number,
): Promise<readonly Shown[]> => {
  const [first, ...rest] = lines.map((asked) => newestOf(db, asked, most))
  if (first === undefined) return []
  const pages = await db.batch([first, ...rest])
  const said = await Words.of(db, reader, pages.flat())
  return lines.map((asked, index) => {
    const page = pages[index] ?? []
    return {
      ...asked,
      more: page.length > most,
      items: page.slice(0, most).flatMap((row) => {
        const told = read(row)
        return told ? [{ ...told, line: row.line, said: [...said(row)] }] : []
      }),
    }
  })
}

/** One item as `reader` sees it, with what was said of it. */
const shown = async (
  db: Database,
  reader: string,
  { gameId, line, item }: Asked & { readonly item: string },
): Promise<Item | null> => {
  const told = await one(db, gameId, line, item)
  if (!told) return null
  const said = await Words.of(db, reader, [{ gameId, line, item }])
  return { ...told, line, said: [...said({ gameId, line, item })] }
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
  const found = await shown(db, reader, { gameId: at.gameId, ...asked })
  if (!found) return lines
  return lines.map((each) => (each === at ? { ...at, items: [...at.items, found] } : each))
}

const NAMED_FILE = /[0-9a-f]{64}\.[a-z0-9]{2,5}/g

/**
 * Takes away the files that no item names any more; one that came today may still be waiting for its item. The name of
 * one that the bucket lost goes as well, so that its game is asked for it anew.
 */
const clearFiles = async (db: Database, bucket: R2Bucket, now: Date): Promise<number> => {
  const every = await db.select({ id: houseGame.id }).from(houseGame)
  let cleared = 0
  for (const { id } of every) {
    // The names first: a file that comes in between is then on the list alone.
    const names = await ItemFiles.namesOf(db, id)
    const files = await ItemFiles.list(bucket, id)
    const lost = names.filter((name) => !files.has(name))
    if (lost.length > 0)
      telemetry.incident('games', 'the bucket lost pictures of a game', {
        game: id,
        files: lost.length,
      })
    const [told, parcels] = await Promise.all([
      db.select({ says: gameItem.told }).from(gameItem).where(eq(gameItem.gameId, id)),
      db.select({ says: gameParcel.parcel }).from(gameParcel).where(eq(gameParcel.gameId, id)),
    ])
    const named = new Set([...told, ...parcels].flatMap(({ says }) => says.match(NAMED_FILE) ?? []))
    const old = [...files].flatMap(([name, came]) =>
      named.has(name) || now.getTime() - came.getTime() < DAY_MS ? [] : [name],
    )
    await ItemFiles.remove({ db, bucket }, id, [...lost, ...old])
    cleared += old.length
  }
  return cleared
}

export const Tells = { games, items, one, shown, newest, withItem, clearFiles } as const
