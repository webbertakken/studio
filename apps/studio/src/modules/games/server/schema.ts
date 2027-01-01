// The games' tables (docs/specs/011-games/games.md; migrations 0044 and 0052 to 0054).
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import {
  type Grant,
  type Played,
  type Rating,
  type Reach,
  WORD_KINDS,
  type WordState,
} from '../../../shared/games/gamesApi'

const moment = (name: string) => integer(name, { mode: 'timestamp_ms' })
const person = (name: string) =>
  text(name)
    .notNull()
    .references(() => user.id)

/** What holds a key: one house has many games, another just one. */
export const gameHouse = sqliteTable(
  'gameHouse',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    keyHash: text('keyHash').notNull(),
    createdBy: person('createdBy'),
    createdAt: moment('createdAt').notNull(),
    /** When its key was last used to tell anything. */
    heardAt: moment('heardAt'),
    /** The address that hears when a stock of its games became another. */
    bell: text('bell'),
  },
  (table) => [uniqueIndex('gameHouse_key_idx').on(table.keyHash)],
)

export const houseGame = sqliteTable(
  'houseGame',
  {
    id: text('id').primaryKey(),
    houseId: text('houseId')
      .notNull()
      .references(() => gameHouse.id),
    /** What the game calls itself. */
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    lines: text('lines').notNull(),
    /** The lines that were told by themselves, by their ids. */
    apart: text('apart').notNull().default('{}'),
    agents: integer('agents').notNull(),
    /** What Audition's cue sheet calls the game. */
    sheet: text('sheet'),
    toldAt: moment('toldAt').notNull(),
  },
  (table) => [uniqueIndex('houseGame_slug_idx').on(table.houseId, table.slug)],
)

const gameId = () =>
  text('gameId')
    .notNull()
    .references(() => houseGame.id)

export const gameItem = sqliteTable(
  'gameItem',
  {
    gameId: gameId(),
    line: text('line').notNull(),
    item: text('item').notNull(),
    told: text('told').notNull(),
    at: moment('at').notNull(),
    /** Since when what can be played there is as it is; null where nothing can. */
    standsSince: moment('standsSince'),
    /** The stop at which it asks something of a person. */
    asks: text('asks'),
  },
  (table) => [
    primaryKey({ columns: [table.gameId, table.line, table.item] }),
    index('gameItem_newest_idx').on(table.gameId, table.line, table.at),
    index('gameItem_since_idx').on(table.gameId, table.line, table.item, table.standsSince),
  ],
)

/** What an item hands to its game, apart from the item: the stock is read from the index alone. */
export const gameParcel = sqliteTable(
  'gameParcel',
  {
    gameId: gameId(),
    line: text('line').notNull(),
    item: text('item').notNull(),
    mark: text('mark').notNull(),
    parcel: text('parcel').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.gameId, table.line, table.item] }),
    index('gameParcel_stock_idx').on(table.gameId, table.line, table.item, table.mark),
  ],
)

/** A file that a game sent, which lies in the bucket under this name. */
export const gameFile = sqliteTable(
  'gameFile',
  { gameId: gameId(), name: text('name').notNull() },
  (table) => [primaryKey({ columns: [table.gameId, table.name] })],
)

export const gameWord = sqliteTable(
  'gameWord',
  {
    id: text('id').primaryKey(),
    gameId: gameId(),
    line: text('line').notNull(),
    item: text('item').notNull(),
    kind: text('kind', { enum: WORD_KINDS }).notNull(),
    stop: text('stop'),
    place: text('place'),
    take: text('take'),
    words: text('words').notNull(),
    rating: text('rating').$type<Rating>(),
    yes: integer('yes', { mode: 'boolean' }),
    played: text('played', { mode: 'json' }).$type<Played>(),
    reach: text('reach').$type<Reach>().notNull(),
    saidBy: person('saidBy'),
    byAgent: integer('byAgent', { mode: 'boolean' }).notNull(),
    saidAt: moment('saidAt').notNull(),
    state: text('state').$type<WordState>().notNull(),
    heldBy: text('heldBy'),
    heldUntil: moment('heldUntil'),
    /** Whose hold it is: made anew each time the word is taken. */
    lease: text('lease'),
    says: text('says'),
    endedAt: moment('endedAt'),
  },
  (table) => [index('gameWord_item_idx').on(table.gameId, table.line, table.item, table.saidAt)],
)

/** An empty `gameId` is the whole house, the games that come later too. */
export const gameGrant = sqliteTable(
  'gameGrant',
  {
    houseId: text('houseId')
      .notNull()
      .references(() => gameHouse.id),
    gameId: text('gameId').notNull(),
    userId: person('userId'),
    may: text('may').$type<Grant>().notNull(),
    givenBy: person('givenBy'),
    givenAt: moment('givenAt').notNull(),
  },
  (table) => [primaryKey({ columns: [table.houseId, table.gameId, table.userId] })],
)
