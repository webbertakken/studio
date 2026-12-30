// A person's word on an item (docs/specs/011-games/games.md, What follows from a word): kept as it was said, taken by the
// game's own keeper for a while at a time, and ended when the game says that it plays.
import { and, asc, eq, gte, inArray, notExists, or, sql } from 'drizzle-orm'
import { alias, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import type { NewWord, TakenWord, ToldItem, Word } from '../../../shared/games/gamesApi'
import { telemetry } from '../../../shared/telemetry'
import { type gameItem, gameWord, houseGame } from './schema'

type WordRow = typeof gameWord.$inferSelect
type ItemRow = Pick<typeof gameItem.$inferSelect, 'gameId' | 'line' | 'item'>

/** Written out and never bound: only then does SQLite read the index that holds the open words alone. */
const isOpen = sql`${gameWord.state} IN ('said', 'taken')`

/** Whether a text column is one of `values`: as one JSON value, for D1 binds a hundred at most. */
const isOneOf = (column: SQLiteColumn, values: Iterable<string>) =>
  sql`${column} IN (SELECT value FROM json_each(${JSON.stringify([...new Set(values)])}))`

const keyOf = ({ gameId, line, item }: ItemRow): string => `${gameId}/${line}/${item}`

/** A word as a person reads it; one whose keeper's time ran out is nobody's any more. */
const wordOf = (row: WordRow, name: string, reader: string, now: Date): Word => {
  const isLapsed = row.state === 'taken' && row.heldUntil !== null && row.heldUntil < now
  return {
    id: row.id,
    kind: row.kind,
    stop: row.stop,
    place: row.place,
    take: row.take,
    words: row.words,
    reach: row.reach,
    by: name,
    mine: row.saidBy === reader,
    byAgent: row.byAgent,
    at: row.saidAt.toISOString(),
    state: isLapsed ? 'said' : row.state,
    heldBy: isLapsed ? null : row.heldBy,
    says: isLapsed ? null : row.says,
    endedAt: row.endedAt?.toISOString() ?? null,
  }
}

/** What was said of these items, oldest first; what was taken back is not shown. */
const of = async (db: Database, reader: string, items: readonly ItemRow[]) => {
  const now = new Date()
  const rows =
    items.length === 0
      ? []
      : await db
          .select({ word: gameWord, name: user.name })
          .from(gameWord)
          .innerJoin(user, eq(user.id, gameWord.saidBy))
          .where(
            and(
              isOneOf(
                gameWord.gameId,
                items.map((one) => one.gameId),
              ),
              isOneOf(
                gameWord.line,
                items.map((one) => one.line),
              ),
              isOneOf(
                gameWord.item,
                items.map((one) => one.item),
              ),
              sql`${gameWord.state} <> 'withdrawn'`,
            ),
          )
          .orderBy(asc(gameWord.saidAt))
  const said = Map.groupBy(rows, ({ word }) => keyOf(word))
  return (item: ItemRow): readonly Word[] =>
    (said.get(keyOf(item)) ?? []).map(({ word, name }) => wordOf(word, name, reader, now))
}

/** The take that a choice names, or why it cannot be chosen. */
const chosenTake = (
  told: ToldItem,
  { stop, place, take }: Extract<NewWord, { kind: 'choice' }>,
) => {
  const at = told.results.find((one) => one.stop === stop)?.places?.find((one) => one.id === place)
  const found = at?.takes.find((one) => one.id === take)
  if (!at || !found) return refuse(404, 'not_found', 'That take lies there no more; look again')
  if (found.cannot !== undefined) return refuse(409, 'conflict', found.cannot)
  if (at.stands === take) return refuse(409, 'conflict', 'That one stands there already')
  return found
}

/** The open choices at the place of a new one: it stands in their stead. */
const withdrawChoices = (
  db: Database,
  { gameId, line, item }: ItemRow,
  { stop, place }: Extract<NewWord, { kind: 'choice' }>,
  now: Date,
) =>
  db
    .update(gameWord)
    .set({ state: 'withdrawn', endedAt: now })
    .where(
      and(
        eq(gameWord.gameId, gameId),
        eq(gameWord.line, line),
        eq(gameWord.item, item),
        eq(gameWord.kind, 'choice'),
        eq(gameWord.stop, stop),
        eq(gameWord.place, place),
        isOpen,
      ),
    )

/** Keeps a word; a choice takes the place of an open one at the same place. */
const say = async (
  db: Database,
  caller: Caller,
  at: ItemRow & { readonly told: ToldItem },
  asked: NewWord,
  now: Date,
): Promise<Word> => {
  const { gameId, line, item, told } = at
  const said =
    asked.kind === 'choice'
      ? { ...asked, words: chosenTake(told, asked).name, reach: 'item' as const }
      : { ...asked, stop: asked.stop ?? null, place: asked.place ?? null, take: null }
  const row: WordRow = {
    id: crypto.randomUUID(),
    gameId,
    line,
    item,
    ...said,
    saidBy: caller.userId,
    byAgent: caller.kind !== 'member',
    saidAt: now,
    state: 'said',
    heldBy: null,
    heldUntil: null,
    lease: null,
    says: null,
    endedAt: null,
  }
  const insert = db.insert(gameWord).values(row)
  if (asked.kind === 'choice') await db.batch([withdrawChoices(db, at, asked, now), insert])
  else await insert
  telemetry.trace('games', 'a word was said', {
    game: gameId,
    word: row.id,
    kind: row.kind,
    reach: row.reach,
    byAgent: row.byAgent,
  })
  const name = await db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, caller.userId))
    .get()
  return wordOf(row, name?.name ?? '', caller.userId, now)
}

/** Takes a word back that does not play yet; whoever holds it hears so when they next speak of it. */
const withdraw = async (db: Database, gameId: string, id: string, now: Date): Promise<void> => {
  const [row] = await db
    .update(gameWord)
    .set({ state: 'withdrawn', endedAt: now })
    .where(and(eq(gameWord.id, id), eq(gameWord.gameId, gameId), isOpen))
    .returning({ id: gameWord.id })
  if (!row) refuse(409, 'conflict', 'It was answered already')
  telemetry.trace('games', 'a word was taken back', { game: gameId, word: id })
}

type Lease = { readonly by: string; readonly seconds: number }

const until = ({ seconds }: Lease, now: Date): Date => new Date(now.getTime() + seconds * 1000)

/** The oldest open word of these games, held for `lease`. While a choice is carried out its item has no
 *  other word, also one that was taken back, until its keeper has heard so. */
const take = async (
  db: Database,
  houseId: string,
  { games, ...lease }: Lease & { readonly games: readonly string[] },
  now: Date,
): Promise<TakenWord | null> => {
  const held = alias(gameWord, 'held')
  const next = db
    .select({ id: gameWord.id })
    .from(gameWord)
    .innerJoin(houseGame, eq(houseGame.id, gameWord.gameId))
    .where(
      and(
        eq(houseGame.houseId, houseId),
        isOneOf(houseGame.slug, games),
        isOpen,
        or(eq(gameWord.state, 'said'), sql`${gameWord.heldUntil} < ${now.getTime()}`),
        notExists(
          db
            .select({ id: held.id })
            .from(held)
            .where(
              and(
                eq(held.gameId, gameWord.gameId),
                eq(held.line, gameWord.line),
                eq(held.item, gameWord.item),
                eq(held.kind, 'choice'),
                inArray(held.state, ['taken', 'withdrawn']),
                gte(held.heldUntil, now),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(gameWord.saidAt))
    .limit(1)
  const heldUntil = until(lease, now)
  const token = crypto.randomUUID()
  const [row] = await db
    .update(gameWord)
    .set({ state: 'taken', heldBy: lease.by, heldUntil, lease: token })
    .where(inArray(gameWord.id, next))
    .returning()
  if (!row) return null
  const about = await db
    .select({ slug: houseGame.slug, name: user.name })
    .from(houseGame)
    .innerJoin(user, eq(user.id, row.saidBy))
    .where(eq(houseGame.id, row.gameId))
    .get()
  telemetry.trace('games', 'a word was taken', { game: row.gameId, word: row.id })
  return {
    id: row.id,
    game: about?.slug ?? '',
    line: row.line,
    item: row.item,
    kind: row.kind,
    stop: row.stop,
    place: row.place,
    take: row.take,
    words: row.words,
    reach: row.reach,
    by: about?.name ?? '',
    saidAt: row.saidAt.toISOString(),
    lease: token,
    until: heldUntil.toISOString(),
  }
}

/** Changes a word for the keeper whose lease it is; refuses one that was taken back or that another took meanwhile. */
type Held = { readonly id: string; readonly lease: string }

const change = async (
  db: Database,
  houseId: string,
  { id, lease }: Held,
  values: Partial<Pick<WordRow, 'state' | 'heldBy' | 'heldUntil' | 'says' | 'endedAt'>>,
): Promise<void> => {
  const ofHouse = db
    .select({ id: houseGame.id })
    .from(houseGame)
    .where(eq(houseGame.houseId, houseId))
  const isHeld = and(
    eq(gameWord.id, id),
    eq(gameWord.lease, lease),
    inArray(gameWord.gameId, ofHouse),
  )
  const [row] = await db
    .update(gameWord)
    .set(values)
    .where(and(isHeld, eq(gameWord.state, 'taken')))
    .returning({ gameId: gameWord.gameId })
  // Its keeper hears now that it was taken back, and lets go of the item.
  if (!row) await db.update(gameWord).set({ heldUntil: null }).where(isHeld)
  const { gameId } = row ?? refuse(410, 'gone', 'That word was taken back or answered already')
  telemetry.trace('games', 'a word was heard of', {
    game: gameId,
    word: id,
    state: values.state ?? 'taken',
  })
}

/** Holds a word for longer, and says how it stands. */
const hold = (
  db: Database,
  houseId: string,
  held: Held,
  { says, ...asked }: Lease & { readonly says?: string | undefined },
  now: Date,
) =>
  change(db, houseId, held, {
    heldBy: asked.by,
    heldUntil: until(asked, now),
    ...(says !== undefined && { says }),
  })

/** Ends a word: what was asked plays, or the game says why it cannot. */
const end = (
  db: Database,
  houseId: string,
  held: Held,
  { plays, says }: { readonly plays: boolean; readonly says: string },
  now: Date,
) => change(db, houseId, held, { state: plays ? 'plays' : 'refused', says, endedAt: now })

export const Words = { of, say, withdraw, take, hold, end } as const
