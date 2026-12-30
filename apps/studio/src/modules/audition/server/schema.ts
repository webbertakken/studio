// Audition's tables (docs/specs/010-audition/audition.md; migration 0024): a game by its random id, who may open it, the
// sounds made for its moments, and what was chosen at each. A row of a moment that left the sheet stays, set aside.
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { May } from '../../../shared/audition/auditionApi'

export const auditionGame = sqliteTable(
  'auditionGame',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** What the game calls itself in its sheet; null until the first push. */
    sheetId: text('sheetId'),
    sheet: text('sheet'),
    /** The sheet's files as JSON, `{ path: '<sha256>.<ext>' }`. */
    files: text('files').notNull().default('{}'),
    keyHash: text('keyHash').notNull(),
    createdBy: text('createdBy')
      .notNull()
      .references(() => user.id),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    pushedAt: integer('pushedAt', { mode: 'timestamp_ms' }),
    /** When the game last took back what was settled; null while it never did. */
    pulledAt: integer('pulledAt', { mode: 'timestamp_ms' }),
    /** The house of games that the owner tied this sheet to (docs/specs/011-games/games.md). */
    houseId: text('houseId'),
  },
  (table) => [uniqueIndex('auditionGame_key_idx').on(table.keyHash)],
)

const gameId = () =>
  text('gameId')
    .notNull()
    .references(() => auditionGame.id)

export const auditionAccess = sqliteTable(
  'auditionAccess',
  {
    gameId: gameId(),
    userId: text('userId')
      .notNull()
      .references(() => user.id),
    may: text('may').$type<May>().notNull(),
    givenBy: text('givenBy')
      .notNull()
      .references(() => user.id),
    givenAt: integer('givenAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.userId] })],
)

export const auditionTake = sqliteTable(
  'auditionTake',
  {
    gameId: gameId(),
    momentId: text('momentId').notNull(),
    /** `<sha256>.<ext>`: a sound is known by its bytes, wherever its moment goes. */
    file: text('file').notNull(),
    place: integer('place').notNull(),
    name: text('name').notNull(),
    prompt: text('prompt').notNull(),
    model: text('model').notNull(),
    seed: integer('seed'),
    madeBy: text('madeBy')
      .notNull()
      .references(() => user.id),
    madeAt: integer('madeAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.momentId, table.file] })],
)

export const auditionScript = sqliteTable(
  'auditionScript',
  {
    gameId: gameId(),
    momentId: text('momentId').notNull(),
    /** What differs from the game's own lines, as JSON. */
    lines: text('lines').notNull(),
    settled: integer('settled', { mode: 'boolean' }).notNull(),
    revision: integer('revision').notNull(),
    changedBy: text('changedBy')
      .notNull()
      .references(() => user.id),
    changedAt: integer('changedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.momentId] })],
)

/** One row a call to the hosted voice, written before the call (migration 0029). */
export const auditionRecording = sqliteTable(
  'auditionRecording',
  {
    id: text('id').primaryKey(),
    gameId: gameId(),
    lineId: text('lineId').notNull(),
    language: text('language').notNull(),
    words: text('words').notNull(),
    /** What was sent: the direction for the voice, then the words. */
    said: text('said').notNull(),
    voice: text('voice').notNull(),
    model: text('model').notNull(),
    /** Reserved before the call, then what the voice's maker counted. */
    characters: integer('characters').notNull(),
    state: text('state', { enum: ['saying', 'said', 'failed'] }).notNull(),
    file: text('file'),
    madeBy: text('madeBy')
      .notNull()
      .references(() => user.id),
    madeAt: integer('madeAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('auditionRecording_game_idx').on(table.gameId, table.lineId)],
)

/** The songs that were made for a place with music (migration 0030). */
export const auditionSong = sqliteTable(
  'auditionSong',
  {
    gameId: gameId(),
    momentId: text('momentId').notNull(),
    file: text('file').notNull(),
    title: text('title').notNull(),
    about: text('about'),
    prompt: text('prompt').notNull(),
    model: text('model').notNull(),
    seed: integer('seed'),
    seconds: real('seconds').notNull(),
    /** The whole song, in K-weighted dB. */
    level: real('level').notNull(),
    shape: text('shape').notNull(),
    madeBy: text('madeBy')
      .notNull()
      .references(() => user.id),
    madeAt: integer('madeAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.momentId, table.file] })],
)

export const auditionMusic = sqliteTable(
  'auditionMusic',
  {
    gameId: gameId(),
    momentId: text('momentId').notNull(),
    /** The files of the songs that are in, in the order they play, as JSON. */
    pool: text('pool').notNull(),
    settled: integer('settled', { mode: 'boolean' }).notNull(),
    revision: integer('revision').notNull(),
    changedBy: text('changedBy')
      .notNull()
      .references(() => user.id),
    changedAt: integer('changedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.momentId] })],
)

export const auditionSound = sqliteTable(
  'auditionSound',
  {
    gameId: gameId(),
    momentId: text('momentId').notNull(),
    pool: text('pool').notNull(),
    more: text('more').notNull(),
    settled: integer('settled', { mode: 'boolean' }).notNull(),
    /** Counts every change, so that a choice made on an older one is refused. */
    revision: integer('revision').notNull(),
    changedBy: text('changedBy')
      .notNull()
      .references(() => user.id),
    changedAt: integer('changedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.momentId] })],
)
