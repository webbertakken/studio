// Who comes in at a game (docs/specs/011-games/games.md, Who may see and steer): a person by what the owner gave them,
// their agent with the same, and a house by its key.
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { newSecret } from '../../../shared/agentAccess'
import {
  type Grant,
  type House,
  HOUSE_KEY_PREFIX,
  type Standing,
} from '../../../shared/games/gamesApi'
import { sha256Hex } from '../../../shared/kernel'
import { personName } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { gameGrant, gameHouse, houseGame } from './schema'
import { WHOLE_HOUSE } from './sheetGrant'

export type GameRow = typeof houseGame.$inferSelect
export type HouseRow = typeof gameHouse.$inferSelect

/** The one answer to no access, no such game and a wrong id: which of them it is, it does not say. */
export const noSuchGame = (): never => refuse(404, 'not_found', 'No such game')

/** What the person behind `userId` may do with a game: everything as the owner, else the wider of what they were given,
 *  which its name sorts last. */
const standingOf = (userId: string) => sql<Standing | null>`CASE
  WHEN (SELECT u.role FROM user u WHERE u.id = ${userId}) = 'owner' THEN 'owns'
  ELSE (SELECT max(g.may) FROM gameGrant g
    WHERE g.houseId = houseGame.houseId AND g.userId = ${userId}
      AND g.gameId IN (${WHOLE_HOUSE}, houseGame.id)) END`

export type OpenedGame = { readonly row: GameRow; readonly may: Standing }

/** The games `caller` may see, by name; a connected app sees none. */
const seen = async (db: Database, caller: Caller): Promise<readonly OpenedGame[]> => {
  if (caller.kind === 'app') return []
  const rows = await db
    .select({ row: houseGame, may: standingOf(caller.userId) })
    .from(houseGame)
    .orderBy(asc(houseGame.name))
  return rows.flatMap(({ row, may }) => (may === null ? [] : [{ row, may }]))
}

/** The game, when `caller` may see it, and steer it where `need` asks that; to anybody else it does not exist. */
const open = async (db: Database, caller: Caller, id: string, need: Grant): Promise<OpenedGame> => {
  const found =
    caller.kind === 'app'
      ? undefined
      : await db
          .select({ row: houseGame, may: standingOf(caller.userId) })
          .from(houseGame)
          .where(eq(houseGame.id, id))
          .get()
  if (!found || found.may === null) {
    telemetry.trace('games', 'a game was not opened', { callerKind: caller.kind, game: id })
    return noSuchGame()
  }
  const { row, may } = found
  if (need === 'steers' && may === 'looks')
    return refuse(403, 'forbidden', 'You may look at this game, not steer it')
  return { row, may }
}

/** The owner, signed in as a person: nobody else gives access or makes a key. */
const requireOwner = (caller: Caller): Caller =>
  caller.kind === 'member' && caller.role === 'owner'
    ? caller
    : refuse(403, 'forbidden', 'Only the owner does this, signed in to the studio')

const newKey = async () => {
  const key = newSecret(HOUSE_KEY_PREFIX)
  return { key, keyHash: await sha256Hex(key) }
}

/** A house without games yet, and the key that brings them; the key is answered this once. */
const add = async (db: Database, caller: Caller, name: string, now: Date) => {
  const { userId } = requireOwner(caller)
  const { key, keyHash } = await newKey()
  const id = crypto.randomUUID()
  await db.insert(gameHouse).values({ id, name, keyHash, createdBy: userId, createdAt: now })
  telemetry.trace('games', 'a house was added', { house: id })
  return { id, key }
}

const house = async (db: Database, id: string): Promise<HouseRow> =>
  (await db.select().from(gameHouse).where(eq(gameHouse.id, id)).get()) ??
  refuse(404, 'not_found', 'No such house')

/** A new key; the one before it opens nothing from now on. */
const rekey = async (db: Database, caller: Caller, id: string) => {
  requireOwner(caller)
  await house(db, id)
  const { key, keyHash } = await newKey()
  await db.update(gameHouse).set({ keyHash }).where(eq(gameHouse.id, id))
  telemetry.trace('games', 'a house has a new key', { house: id })
  return { id, key }
}

const keyIn = (authorization: string | undefined): string =>
  (authorization ?? '').replace(/^Bearer /, '')

/** Whether what was sent along has the form of a house's key. */
const isKey = (authorization: string | undefined): boolean =>
  keyIn(authorization).startsWith(HOUSE_KEY_PREFIX)

/** The house a key opens. */
const ofKey = async (db: Database, authorization: string | undefined): Promise<HouseRow> => {
  const key = keyIn(authorization)
  const row = isKey(authorization)
    ? await db
        .select()
        .from(gameHouse)
        .where(eq(gameHouse.keyHash, await sha256Hex(key)))
        .get()
    : undefined
  if (row) return row
  telemetry.trace('games', 'a key opened no house')
  return refuse(401, 'bad_key', 'This key opens no house')
}

/** Every house with its games and who was given what, for the owner. */
const houses = async (db: Database, caller: Caller): Promise<readonly House[]> => {
  requireOwner(caller)
  const [rows, games, grants] = await Promise.all([
    db.select().from(gameHouse).orderBy(asc(gameHouse.name)),
    db
      .select({ id: houseGame.id, name: houseGame.name, houseId: houseGame.houseId })
      .from(houseGame)
      .orderBy(asc(houseGame.name)),
    db
      .select({
        houseId: gameGrant.houseId,
        gameId: gameGrant.gameId,
        may: gameGrant.may,
        id: user.id,
        name: user.name,
        email: user.email,
      })
      .from(gameGrant)
      .innerJoin(user, eq(user.id, gameGrant.userId))
      .orderBy(asc(user.name), asc(gameGrant.gameId)),
  ])
  return rows.map(({ id, name, heardAt }) => ({
    id,
    name,
    heardAt: heardAt?.toISOString() ?? null,
    games: games.flatMap((one) => (one.houseId === id ? [{ id: one.id, name: one.name }] : [])),
    people: grants.flatMap((one) =>
      one.houseId === id
        ? [
            {
              id: one.id,
              name: personName(one),
              game: one.gameId === WHOLE_HOUSE ? null : one.gameId,
              may: one.may,
            },
          ]
        : [],
    ),
  }))
}

type Given = { readonly houseId: string; readonly userId: string; readonly game: string | null }

/** Gives a member one game or the whole house, or changes what they may do there. */
const give = async (
  db: Database,
  caller: Caller,
  { houseId, userId, game, may }: Given & { readonly may: Grant },
  now: Date,
): Promise<void> => {
  const { userId: givenBy } = requireOwner(caller)
  await house(db, houseId)
  const member = await db.select({ role: user.role }).from(user).where(eq(user.id, userId)).get()
  if (!member?.role) refuse(404, 'member_not_found', 'No such member')
  if (game !== null) {
    const isThere = await db
      .select({ id: houseGame.id })
      .from(houseGame)
      .where(and(eq(houseGame.id, game), eq(houseGame.houseId, houseId)))
      .get()
    if (!isThere) noSuchGame()
  }
  const given = { may, givenBy, givenAt: now }
  await db
    .insert(gameGrant)
    .values({ houseId, userId, gameId: game ?? WHOLE_HOUSE, ...given })
    .onConflictDoUpdate({
      target: [gameGrant.houseId, gameGrant.gameId, gameGrant.userId],
      set: given,
    })
  telemetry.trace('games', 'access was given', { house: houseId, game, may })
}

const withdraw = async (
  db: Database,
  caller: Caller,
  { houseId, userId, game }: Given,
): Promise<void> => {
  requireOwner(caller)
  await db
    .delete(gameGrant)
    .where(
      and(
        eq(gameGrant.houseId, houseId),
        eq(gameGrant.userId, userId),
        eq(gameGrant.gameId, game ?? WHOLE_HOUSE),
      ),
    )
  telemetry.trace('games', 'access was withdrawn', { house: houseId, game })
}

/** The games of `house` by what they call themselves. */
const gamesNamed = (db: Database, houseId: string, slugs: readonly string[]) =>
  db
    .select()
    .from(houseGame)
    .where(and(eq(houseGame.houseId, houseId), inArray(houseGame.slug, [...slugs])))

const gameNamed = async (db: Database, houseId: string, slug: string): Promise<GameRow> =>
  (await gamesNamed(db, houseId, [slug]))[0] ?? noSuchGame()

const gamesOf = async (db: Database, houseId: string): Promise<readonly string[]> =>
  (await db.select({ id: houseGame.id }).from(houseGame).where(eq(houseGame.houseId, houseId))).map(
    ({ id }) => id,
  )

export const Doors = {
  seen,
  open,
  add,
  rekey,
  isKey,
  ofKey,
  gamesOf,
  houses,
  give,
  withdraw,
  requireOwner,
  house,
  gameNamed,
} as const
