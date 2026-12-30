// The words Claude is asked to write (docs/specs/008-brainstorm/brainstorming.md, Words; migration 0042).
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'

const moment = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const wordsTask = sqliteTable('wordsTask', {
  id: text('id').primaryKey(),
  uid: text('uid')
    .notNull()
    .references(() => user.id),
  /** What kind of words, by name: "casting ideas". */
  call: text('call').notNull(),
  /** What they are for, for people: "Harbour Lights, The boat docks". */
  about: text('about').notNull(),
  messages: text('messages').notNull(),
  maxCharacters: integer('maxCharacters').notNull(),
  state: text('state', { enum: ['waiting', 'answered', 'refused'] }).notNull(),
  /** What was written; of a refused one the reason. */
  answer: text('answer'),
  askedAt: moment('askedAt').notNull(),
  /** Nobody waits any more after this; null for one that waits as long as it takes. */
  until: moment('until'),
  /** When Runa's relay took it; null while it has not. */
  toldAt: moment('toldAt'),
  endedAt: moment('endedAt'),
})
