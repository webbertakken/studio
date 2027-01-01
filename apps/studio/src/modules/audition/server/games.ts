// Audition's games (docs/specs/010-audition/audition.md): who may open one, what stands in it, and what was chosen.
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import { type Database, database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { newSecret } from '../../../shared/agentAccess'
import {
  type ChosenSound,
  GAME_KEY_PREFIX,
  type GameLine,
  type GamePerson,
  type May,
  type NewTake,
  type OpenGame,
  type Pulled,
  type SheetFiles,
  sheetFiles,
  type Standing,
  type Take,
} from '../../../shared/audition/auditionApi'
import { CueSheet } from '../../../shared/audition/cueSheet'
import { HEARD_DB } from '../../../shared/audition/ear/heard'
import { licenceOf } from '../../../shared/audition/licences'
import { type SoundChoice, THIRTY } from '../../../shared/audition/soundChoice'
import { sha256Hex } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { isGivenSheet } from '../../games/server/sheetGrant'
import { Songs } from './music'
import { Recordings } from './recordings'
import { auditionAccess, auditionGame, auditionSound, auditionTake } from './schema'
import { Scripts } from './scripts'
import { storedChoiceOf, takesChoice } from './storedChoice'

export type GameRow = typeof auditionGame.$inferSelect

/** Who asks to open which game, and what they have to be allowed there. */
export type Opening = {
  readonly db: Database
  readonly caller: Caller
  readonly id: string
  readonly need: Standing
}

export const auditionDatabase = (binding: D1Database): Database => database(binding)

/** The one answer to no access, no such game and a wrong id: which of them it is, it does not say. */
export const noSuchGame = (): never => refuse(404, 'not_found', 'No such game')

const STANDINGS: Readonly<Record<Standing, number>> = { listens: 0, chooses: 1, owns: 2 }

const isPerson = (caller: Caller): boolean => caller.kind === 'member'

/** What the person may do: all of it as the owner, else the wider of what they were given; their agent may do the same. */
const standingOf = (userId: string) => {
  const sheet = { sheet: sql`${auditionGame.sheetId}`, house: sql`${auditionGame.houseId}` }
  return sql<Standing | null>`CASE
  WHEN ${user.role} = 'owner' THEN 'owns'
  WHEN ${auditionAccess.may} = 'chooses' OR ${isGivenSheet(userId, sheet, 'steers')} THEN 'chooses'
  WHEN ${auditionAccess.may} IS NOT NULL OR ${isGivenSheet(userId, sheet, 'looks')} THEN 'listens' END`
}

/** What a game is known by. Its sheet and the files of that are large, so they are read where they are used alone. */
const NAMED = { id: auditionGame.id, name: auditionGame.name, pushedAt: auditionGame.pushedAt }

type NamedGame = Pick<GameRow, keyof typeof NAMED>

const gamesFor = <Columns extends Record<string, SQLiteColumn>>(
  db: Database,
  userId: string,
  columns: Columns,
) =>
  db
    .select({ row: columns, may: standingOf(userId) })
    .from(auditionGame)
    .innerJoin(user, eq(user.id, userId))
    .leftJoin(
      auditionAccess,
      and(eq(auditionAccess.gameId, auditionGame.id), eq(auditionAccess.userId, userId)),
    )

const lineOf = ({ id, name, pushedAt }: NamedGame, may: Standing): GameLine => ({
  id,
  name,
  may,
  pushedAt: pushedAt?.toISOString() ?? null,
})

/** The games `caller` may open, by name; a connected app opens none. */
const list = async (db: Database, caller: Caller): Promise<readonly GameLine[]> => {
  if (caller.kind === 'app') return []
  const rows = await gamesFor(db, caller.userId, NAMED).orderBy(asc(auditionGame.name))
  return rows.flatMap(({ row, may }) => (may === null ? [] : [lineOf(row, may)]))
}

/** The same games by what the page of the games asks of them all, without their sheets. */
const openable = async (db: Database, caller: Caller) => {
  if (caller.kind === 'app') return []
  const { id, name, sheetId, houseId } = auditionGame
  const rows = await gamesFor(db, caller.userId, { id, name, sheetId, houseId }).orderBy(
    asc(auditionGame.name),
  )
  return rows.flatMap(({ row, may }) => (may === null ? [] : [{ ...row, may }]))
}

/** A game whose standing was checked already. */
const rowOf = async (db: Database, id: string): Promise<GameRow> =>
  (await db.select().from(auditionGame).where(eq(auditionGame.id, id)).get()) ?? noSuchGame()

/** Ties a sheet to a house of games, or to none: only the games of that house open it. */
const tie = async (db: Database, id: string, houseId: string | null): Promise<void> => {
  const [tied] = await db
    .update(auditionGame)
    .set({ houseId })
    .where(eq(auditionGame.id, id))
    .returning({ id: auditionGame.id })
  if (!tied) noSuchGame()
  telemetry.trace('audition', 'a sheet was tied to a house', { game: id, house: houseId })
}

/** Remembers that the game took back what is settled now. */
const pulled = async (db: Database, id: string, now: Date): Promise<void> => {
  await db.update(auditionGame).set({ pulledAt: now }).where(eq(auditionGame.id, id))
  telemetry.trace('audition', 'a game took what is settled', { game: id })
}

/** `columns` of the game, when `caller` may do at least `need` with it; without access it does not exist. */
const openColumns = async <Columns extends Record<string, SQLiteColumn>>(
  columns: Columns,
  { db, caller, id, need }: Opening,
) => {
  const found =
    caller.kind === 'app'
      ? undefined
      : await gamesFor(db, caller.userId, columns).where(eq(auditionGame.id, id)).get()
  if (!found || found.may === null) {
    telemetry.trace('audition', 'a game was not opened', { callerKind: caller.kind, game: id })
    return noSuchGame()
  }
  const { row, may } = found
  if (STANDINGS[may] < STANDINGS[need])
    return refuse(403, 'forbidden', 'You may listen to this game, not choose for it')
  if (need === 'owns' && !isPerson(caller))
    return refuse(403, 'forbidden', 'Only the owner does this, signed in to the studio')
  return { row, may }
}

/** The game, for whoever may do at least `need` with it. */
const open = (opening: Opening) => openColumns(NAMED, opening)

/** The same with its sheet. */
const openSheet = (opening: Opening) => openColumns(getTableColumns(auditionGame), opening)

const newKey = async () => {
  const key = newSecret(GAME_KEY_PREFIX)
  return { key, keyHash: await sha256Hex(key) }
}

/** A game without a sheet yet, and the key that brings it; the key is answered this once. */
const add = async (db: Database, caller: Caller, name: string, now: Date) => {
  if (!isPerson(caller) || caller.role !== 'owner')
    return refuse(403, 'forbidden', 'Only the owner adds a game, signed in to the studio')
  const { key, keyHash } = await newKey()
  const id = crypto.randomUUID()
  await db
    .insert(auditionGame)
    .values({ id, name, keyHash, createdBy: caller.userId, createdAt: now })
  telemetry.trace('audition', 'a game was added', { game: id })
  return { game: { id, name, may: 'owns', pushedAt: null } satisfies GameLine, key }
}

/** A new key; the one before it opens nothing from now on. */
const rekey = async (db: Database, id: string): Promise<string> => {
  const { key, keyHash } = await newKey()
  await db.update(auditionGame).set({ keyHash }).where(eq(auditionGame.id, id))
  telemetry.trace('audition', 'a game has a new key', { game: id })
  return key
}

/** The game a key opens. */
const ofKey = async (db: Database, key: string): Promise<GameRow> => {
  const row = key.startsWith(GAME_KEY_PREFIX)
    ? await db
        .select()
        .from(auditionGame)
        .where(eq(auditionGame.keyHash, await sha256Hex(key)))
        .get()
    : undefined
  if (row) return row
  telemetry.trace('audition', 'a key opened no game')
  return refuse(401, 'bad_key', 'This key opens no game')
}

const sheetOf = ({ id, sheet }: GameRow): CueSheet | null => {
  if (sheet === null) return null
  const reading = CueSheet.read(JSON.parse(sheet))
  if (reading.ok) return reading.sheet
  telemetry.incident('audition', 'a stored sheet does not read', { game: id })
  return null
}

const filesOf = ({ files }: GameRow): SheetFiles => sheetFiles.parse(JSON.parse(files))

const chosenOf = (row: typeof auditionSound.$inferSelect): ChosenSound => ({
  ...storedChoiceOf(row),
  revision: row.revision,
})

const grouped = <Row, Value>(
  rows: readonly Row[],
  momentOf: (row: Row) => string,
  valueOf: (row: Row) => Value,
): Record<string, Value[]> => {
  const groups: Record<string, Value[]> = {}
  for (const row of rows) (groups[momentOf(row)] ??= []).push(valueOf(row))
  return groups
}

const takeOf = ({
  file,
  place,
  name,
  prompt,
  model,
  seed,
}: typeof auditionTake.$inferSelect): Take => ({ file, place, name, prompt, model, seed })

/** The thirty by their places, then what was made since in the order it came. */
const inOrder = [
  sql`min(${auditionTake.place}, ${THIRTY})`,
  asc(auditionTake.madeAt),
  asc(auditionTake.place),
]

/** Everything the page of a game shows. */
const read = async (db: Database, row: GameRow, may: Standing): Promise<OpenGame> => {
  const [takes, sounds, scripts, recordings, { songs, music }] = await Promise.all([
    db
      .select()
      .from(auditionTake)
      .where(eq(auditionTake.gameId, row.id))
      .orderBy(...inOrder),
    db.select().from(auditionSound).where(eq(auditionSound.gameId, row.id)),
    Scripts.read(db, row.id),
    Recordings.read(db, row.id),
    Songs.read(db, row.id),
  ])
  return {
    game: lineOf(row, may),
    sheet: sheetOf(row),
    files: filesOf(row),
    takes: grouped(takes, (one) => one.momentId, takeOf),
    sounds: Object.fromEntries(sounds.map((one) => [one.momentId, chosenOf(one)])),
    scripts,
    recordings: [...recordings],
    songs,
    music,
  }
}

/** Files a sound at its place of the moment; the same bytes there again only bring their words up to date. */
const addTake = async (
  db: Database,
  { gameId, madeBy, file }: { readonly gameId: string; readonly madeBy: string; file: string },
  { moment, ...made }: NewTake,
  now: Date,
): Promise<void> => {
  await db
    .insert(auditionTake)
    .values({ gameId, momentId: moment, file, madeBy, madeAt: now, ...made })
    .onConflictDoUpdate({
      target: [auditionTake.gameId, auditionTake.momentId, auditionTake.file],
      set: made,
    })
}

/** Keeps a choice made on `revision`; a choice made on an older one is refused, so that nobody's work is lost. */
const choose = async (
  db: Database,
  { gameId, momentId, changedBy }: { gameId: string; momentId: string; changedBy: string },
  { choice, revision }: { readonly choice: SoundChoice; readonly revision: number },
  now: Date,
): Promise<number> => {
  const kept = {
    pool: JSON.stringify(choice.pool),
    more: JSON.stringify(choice.more),
    settled: choice.settled,
    revision: revision + 1,
    changedBy,
    changedAt: now,
  }
  const [row] = await db
    .insert(auditionSound)
    .values({ gameId, momentId, ...kept })
    .onConflictDoUpdate({
      target: [auditionSound.gameId, auditionSound.momentId],
      set: kept,
      setWhere: takesChoice(
        auditionSound.revision,
        revision,
        and(
          eq(auditionSound.pool, kept.pool),
          eq(auditionSound.more, kept.more),
          eq(auditionSound.settled, kept.settled),
        ),
      ),
    })
    .returning({ revision: auditionSound.revision })
  return row?.revision ?? refuse(409, 'conflict', 'Somebody chose here since; look again')
}

/** What is settled, for the game to take back: every sound with its words, its model and its licence, and every line. */
const settled = async (db: Database, game: GameRow): Promise<Pulled> => {
  const gameId = game.id
  const [takes, sounds, scripts, music] = await Promise.all([
    db.select().from(auditionTake).where(eq(auditionTake.gameId, gameId)),
    db
      .select()
      .from(auditionSound)
      .where(and(eq(auditionSound.gameId, gameId), eq(auditionSound.settled, true)))
      .orderBy(asc(auditionSound.momentId)),
    Scripts.settled(db, gameId, sheetOf(game)),
    Songs.settled(db, gameId),
  ])
  const made = new Map(takes.map((one) => [`${one.momentId}/${one.file}`, one]))
  return {
    heardDb: HEARD_DB,
    sounds: sounds.map((row) => ({
      moment: row.momentId,
      settledAt: row.changedAt.toISOString(),
      pool: chosenOf(row).pool.flatMap((sound) => {
        const take = made.get(`${row.momentId}/${sound.take}`)
        if (!take) return []
        const { prompt, model, seed } = take
        return [{ ...sound, prompt, model, seed, licence: licenceOf(model) }]
      }),
    })),
    scripts,
    music,
  }
}

const people = async (db: Database, gameId: string): Promise<readonly GamePerson[]> =>
  db
    .select({ id: user.id, name: user.name, may: auditionAccess.may })
    .from(auditionAccess)
    .innerJoin(user, eq(user.id, auditionAccess.userId))
    .where(eq(auditionAccess.gameId, gameId))
    .orderBy(asc(user.name))

/** Gives a member access, or changes what they may do. */
const give = async (
  db: Database,
  { gameId, userId, may, givenBy }: { gameId: string; userId: string; may: May; givenBy: string },
  now: Date,
): Promise<void> => {
  const member = await db.select({ role: user.role }).from(user).where(eq(user.id, userId)).get()
  if (!member?.role) refuse(404, 'member_not_found', 'No such member')
  await db
    .insert(auditionAccess)
    .values({ gameId, userId, may, givenBy, givenAt: now })
    .onConflictDoUpdate({
      target: [auditionAccess.gameId, auditionAccess.userId],
      set: { may, givenBy, givenAt: now },
    })
  telemetry.trace('audition', 'access was given', { game: gameId, may })
}

const withdraw = async (db: Database, gameId: string, userId: string): Promise<void> => {
  await db
    .delete(auditionAccess)
    .where(and(eq(auditionAccess.gameId, gameId), eq(auditionAccess.userId, userId)))
  telemetry.trace('audition', 'access was withdrawn', { game: gameId })
}

export const Games = {
  openable,
  rowOf,
  tie,
  pulled,
  list,
  open,
  openSheet,
  add,
  rekey,
  ofKey,
  sheetOf,
  filesOf,
  read,
  addTake,
  choose,
  settled,
  people,
  give,
  withdraw,
} as const
