// The reports' tables (docs/specs/012-reports/reports.md; migration 0049).
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import { REPORT_KINDS } from '../../../shared/reports/reportsApi'

const moment = (name: string) => integer(name, { mode: 'timestamp_ms' })

/** A report that Reflex does not have yet. */
export const sentReport = sqliteTable(
  'sentReport',
  {
    id: text('id').primaryKey(),
    reporter: text('reporter')
      .notNull()
      .references(() => user.id),
    at: moment('at').notNull(),
    kind: text('kind', { enum: REPORT_KINDS }).notNull(),
    title: text('title').notNull(),
    details: text('details'),
    /** The message to Reflex as it goes out, its picture included. */
    whole: text('whole').notNull(),
    tries: integer('tries').notNull().default(0),
    tryAt: moment('tryAt').notNull(),
  },
  (table) => [
    index('sentReport_tryAt_idx').on(table.tryAt),
    index('sentReport_reporter_idx').on(table.reporter),
  ],
)

/** Whoever ever reported, and until when they read what was answered. */
export const reportReader = sqliteTable('reportReader', {
  userId: text('userId')
    .primaryKey()
    .references(() => user.id),
  readAt: moment('readAt').notNull(),
})

/** A release of the studio that Reflex was told of. */
export const toldRelease = sqliteTable('toldRelease', {
  release: text('release').primaryKey(),
  toldAt: moment('toldAt').notNull(),
})
