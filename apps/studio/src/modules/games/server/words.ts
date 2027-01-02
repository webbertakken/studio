// A person's word on an item (docs/specs/011-games/games.md, What follows from a word): kept as it was said, taken by the
// game's own keeper for a while at a time, and ended when the game says that it plays.
import { and, asc, eq, gte, inArray, not, notExists, or, type SQL, sql } from 'drizzle-orm'
import { alias, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import type { Feedback, NewWord, TakenWord, ToldItem, Word } from '../../../shared/games/gamesApi'
import { personName } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { isOwnersOwn } from './ownersOwn'
import { gameHouse, gameItem, gameWord, houseGame } from './schema'

type WordRow = typeof gameWord.$inferSelect
type ItemRow = Pick<typeof gameItem.$inferSelect, 'gameId' | 'line' | 'item'>

/** Who said a word, as `personName` reads them. */
const speaker = { name: user.name, email: user.email }

/** Written out and never bound: only then does SQLite read the index that holds the open words alone. */
const isOpen = sql`${gameWord.state} IN ('said', 'taken')`

/** An answer stands from the moment it is said, and no keeper is handed it: until then nothing else stands so. */
const isStandingAnswer = sql`(${gameWord.kind} = 'answer' AND ${gameWord.state} = 'plays')`

/** What may still be taken back, or have another word in its stead. */
const isToEnd = or(isOpen, isStandingAnswer)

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
    rating: row.rating,
    yes: row.yes,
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
          .select({ word: gameWord, by: speaker })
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
    (said.get(keyOf(item)) ?? []).map(({ word, by }) => wordOf(word, personName(by), reader, now))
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

/** Refuses a verdict on two pictures that lie there no more. */
const requirePlayed = (
  told: ToldItem,
  { stop, of: second }: Extract<NewWord, { kind: 'verdict' }>,
) => {
  const play = told.results.find((one) => one.stop === stop)?.play
  if (!play) refuse(404, 'not_found', 'There is nothing to play there')
  if (play?.files[1] !== second)
    refuse(409, 'conflict', 'It was made anew while you played; close it and play it again')
}

/** What the button says that answers what is asked there. */
const answeredBy = (told: ToldItem, { stop, yes }: Extract<NewWord, { kind: 'answer' }>) => {
  const asks = told.results.find((one) => one.stop === stop)?.asks
  return asks?.[yes ? 'yes' : 'no'] ?? refuse(404, 'not_found', 'Nothing is asked there any more')
}

/** What a word says beside where it was said; refuses one that does not fit what lies there. */
const saidOf = (told: ToldItem, asked: NewWord) => {
  const none = {
    place: null,
    take: null,
    rating: null,
    yes: null,
    played: null,
    reach: 'item' as const,
  }
  if (asked.kind === 'answer') return { ...none, ...asked, words: answeredBy(told, asked) }
  if (asked.kind === 'choice') return { ...none, ...asked, words: chosenTake(told, asked).name }
  if (asked.kind === 'wish')
    return { ...none, ...asked, stop: asked.stop ?? null, place: asked.place ?? null }
  requirePlayed(told, asked)
  const { kind, stop, played, rating = null, words = '' } = asked
  return { ...none, kind, stop, played, rating, words }
}

/** The answers that a caller may not change: another person, those that the owner gave. */
const closedTo = (caller: Caller): SQL =>
  caller.role === 'owner' ? sql`FALSE` : sql`(${isStandingAnswer} AND ${isOwnersOwn})`

/** Refuses whoever may not change these answers: an agent and an app always, as a game asks a person. */
const requireAnswerer = async (db: Database, caller: Caller, answers: SQL | undefined) => {
  if (caller.kind !== 'member') {
    telemetry.trace('games', 'an answer was refused, as no person gave it', {
      callerKind: caller.kind,
    })
    refuse(403, 'forbidden', 'A person answers this, signed in to the studio')
  }
  const owners = await db
    .select({ id: gameWord.id })
    .from(gameWord)
    .where(and(answers, closedTo(caller)))
    .get()
  if (owners) refuse(409, 'conflict', 'The owner answered this, and only the owner changes it')
}

/** What a new word stands in the stead of: the answer, unless it is closed to who speaks; the open choice at its place, and
 *  the open verdict of the same person. */
const replacedBy = (asked: NewWord, caller: Caller): SQL | undefined => {
  if (asked.kind === 'wish') return undefined
  if (asked.kind === 'answer') return and(isStandingAnswer, not(closedTo(caller)))
  return and(
    eq(gameWord.kind, asked.kind),
    eq(gameWord.stop, asked.stop),
    asked.kind === 'choice' ? eq(gameWord.place, asked.place) : eq(gameWord.saidBy, caller.userId),
  )
}

const isAt = ({ gameId, line, item }: ItemRow) =>
  and(eq(gameWord.gameId, gameId), eq(gameWord.line, line), eq(gameWord.item, item))

const withdrawReplaced = (db: Database, at: ItemRow, replaced: SQL, now: Date) =>
  db
    .update(gameWord)
    .set({ state: 'withdrawn', endedAt: now })
    .where(and(isAt(at), replaced, isToEnd))

/** Keeps a word, in the stead of the open ones that it replaces. */
const say = async (
  db: Database,
  caller: Caller,
  at: ItemRow & { readonly told: ToldItem },
  asked: NewWord,
  now: Date,
): Promise<Word> => {
  const { gameId, line, item, told } = at
  if (asked.kind === 'answer') await requireAnswerer(db, caller, isAt(at))
  const row: WordRow = {
    id: crypto.randomUUID(),
    gameId,
    line,
    item,
    ...saidOf(told, asked),
    saidBy: caller.userId,
    byAgent: caller.kind !== 'member',
    saidAt: now,
    state: asked.kind === 'answer' ? 'plays' : 'said',
    heldBy: null,
    heldUntil: null,
    lease: null,
    says: null,
    endedAt: asked.kind === 'answer' ? now : null,
  }
  const insert = db.insert(gameWord).values(row)
  const replaced = replacedBy(asked, caller)
  if (replaced) await db.batch([withdrawReplaced(db, at, replaced, now), insert])
  else await insert
  telemetry.trace('games', 'a word was said', {
    game: gameId,
    word: row.id,
    kind: row.kind,
    reach: row.reach,
    byAgent: row.byAgent,
  })
  const by = await db.select(speaker).from(user).where(eq(user.id, caller.userId)).get()
  return wordOf(row, by ? personName(by) : '', caller.userId, now)
}

/** Takes a word back that does not play yet; whoever holds it hears so when they next speak of it. */
const withdraw = async (
  db: Database,
  caller: Caller,
  { gameId, id }: { readonly gameId: string; readonly id: string },
  now: Date,
): Promise<void> => {
  const isIt = and(eq(gameWord.id, id), eq(gameWord.gameId, gameId))
  const said = await db.select({ kind: gameWord.kind }).from(gameWord).where(isIt).get()
  if (said?.kind === 'answer') await requireAnswerer(db, caller, isIt)
  const [row] = await db
    .update(gameWord)
    .set({ state: 'withdrawn', endedAt: now })
    .where(and(isIt, isToEnd))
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
    .select({ slug: houseGame.slug, by: speaker })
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
    rating: row.rating,
    played: row.played,
    reach: row.reach,
    by: about ? personName(about.by) : '',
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

/** The most that is read of what waits (default); the oldest come first, so that none waits unseen. */
const PENDING_MOST = 500

/** What people said of these games and nobody answered yet, house by house. */
const pending = async (
  db: Database,
  reader: string,
  games: readonly string[],
): Promise<Feedback> => {
  const now = new Date()
  const rows = await db
    .select({
      word: gameWord,
      by: speaker,
      house: { id: gameHouse.id, name: gameHouse.name },
      game: { id: houseGame.id, slug: houseGame.slug, name: houseGame.name },
      itemName: sql<string | null>`json_extract(${gameItem.told}, '$.name')`,
    })
    .from(gameWord)
    .innerJoin(user, eq(user.id, gameWord.saidBy))
    .innerJoin(houseGame, eq(houseGame.id, gameWord.gameId))
    .innerJoin(gameHouse, eq(gameHouse.id, houseGame.houseId))
    .leftJoin(
      gameItem,
      and(
        eq(gameItem.gameId, gameWord.gameId),
        eq(gameItem.line, gameWord.line),
        eq(gameItem.item, gameWord.item),
      ),
    )
    .where(and(isOneOf(gameWord.gameId, games), isOpen))
    .orderBy(asc(gameWord.saidAt))
    .limit(PENDING_MOST)
  const houses = Map.groupBy(rows, ({ house }) => house.id)
  return {
    houses: [...houses.values()]
      .flatMap((said) => {
        const [first] = said
        if (!first) return []
        const words = said.map(({ word, by, game, itemName }) => ({
          ...wordOf(word, personName(by), reader, now),
          game,
          line: word.line,
          item: word.item,
          itemName,
          played: word.played,
        }))
        return [{ ...first.house, words }]
      })
      .toSorted((one, other) => one.name.localeCompare(other.name)),
  }
}

export const Words = { of, say, withdraw, take, hold, end, pending } as const
