// Castings' tables (docs/specs/010-audition/castings.md; migration 0037): a casting is one row with all a step needs, its takes stand apart.
import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../../server/auth/schema'
import { CASTING_STATES } from '../../../../shared/casting/castingWork'
import { JUDGE_SUBJECTS } from '../../../../shared/types/audioJudge'
import { auditionGame } from '../schema'

const moment = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const auditionCasting = sqliteTable('auditionCasting', {
  id: text('id').primaryKey(),
  gameId: text('gameId')
    .notNull()
    .references(() => auditionGame.id),
  momentId: text('momentId').notNull(),
  subject: text('subject', { enum: JUDGE_SUBJECTS }).notNull(),
  state: text('state', { enum: CASTING_STATES }).notNull(),
  brief: text('brief').notNull(),
  work: text('work').notNull(),
  result: text('result').notNull(),
  waits: text('waits'),
  why: text('why'),
  /** Counts every step and every stop, so that a step that was overtaken writes nothing. */
  revision: integer('revision').notNull(),
  busyUntil: moment('busyUntil').notNull(),
  /** Somebody wanted to step it while a step had it. */
  again: integer('again', { mode: 'boolean' }).notNull(),
  /** Steps in a row that began and never ended. */
  stumbles: integer('stumbles').notNull(),
  wakeAt: moment('wakeAt').notNull(),
  steppedAt: moment('steppedAt').notNull(),
  inFlight: integer('inFlight').notNull(),
  wantsRoom: integer('wantsRoom', { mode: 'boolean' }).notNull(),
  startedBy: text('startedBy')
    .notNull()
    .references(() => user.id),
  startedAt: moment('startedAt').notNull(),
  endedAt: moment('endedAt'),
})

export const auditionCastingTake = sqliteTable(
  'auditionCastingTake',
  {
    castingId: text('castingId')
      .notNull()
      .references(() => auditionCasting.id),
    /** Its idea and its try: "1a-3". */
    id: text('id').notNull(),
    file: text('file'),
    seconds: real('seconds'),
    /** Why nobody hears it: what the gate found, or why it was lost. */
    why: text('why'),
    heard: text('heard'),
  },
  (table) => [primaryKey({ columns: [table.castingId, table.id] })],
)

/** What a person asked in his own words, until he takes it back (migration 0038). */
export const auditionWish = sqliteTable('auditionWish', {
  id: text('id').primaryKey(),
  gameId: text('gameId')
    .notNull()
    .references(() => auditionGame.id),
  /** Null for a wish that holds for the whole game. */
  momentId: text('momentId'),
  words: text('words').notNull(),
  madeBy: text('madeBy')
    .notNull()
    .references(() => user.id),
  madeAt: moment('madeAt').notNull(),
  /** Of sounds or of songs (migration 0039). */
  subject: text('subject', { enum: JUDGE_SUBJECTS }).notNull(),
})

export const auditionRefusal = sqliteTable('auditionRefusal', {
  id: text('id').primaryKey(),
  gameId: text('gameId')
    .notNull()
    .references(() => auditionGame.id),
  momentId: text('momentId').notNull(),
  file: text('file').notNull(),
  name: text('name').notNull(),
  why: text('why'),
  /** What it was made from: a take leaves its place with its shortlist, and the next words are to differ from these. */
  prompt: text('prompt'),
  refusedBy: text('refusedBy')
    .notNull()
    .references(() => user.id),
  refusedAt: moment('refusedAt').notNull(),
  subject: text('subject', { enum: JUDGE_SUBJECTS }).notNull(),
})
