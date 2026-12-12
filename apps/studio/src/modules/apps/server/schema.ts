// The connected apps (connected-apps.md, Registration): one row per app, its manifest as read.
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { Scope } from '../../../shared/scopes'
import type { AppManifest } from './manifest'

export const appStatuses = ['pending', 'approved', 'disabled'] as const

export type AppStatus = (typeof appStatuses)[number]

export const connectedApp = sqliteTable('connectedApp', {
  /** The manifest's `id`. */
  id: text('id').primaryKey(),
  origin: text('origin').notNull().unique(),
  /** The manifest as last read and validated. */
  manifest: text('manifest', { mode: 'json' }).$type<AppManifest>().notNull(),
  status: text('status').$type<AppStatus>().notNull(),
  /** The scopes the owner approved; a manifest asking for more waits for approval again. */
  approvedScopes: text('approvedScopes', { mode: 'json' }).$type<ReadonlyArray<Scope>>().notNull(),
  /** The delivery signing secret, sealed with the studio's key; null until approved. */
  sealedSecret: text('sealedSecret'),
  addedBy: text('addedBy')
    .notNull()
    .references(() => user.id),
  addedAt: integer('addedAt', { mode: 'timestamp_ms' }).notNull(),
  approvedAt: integer('approvedAt', { mode: 'timestamp_ms' }),
  /** When the manifest was last read, and the last read's errors (null: it was valid). */
  readAt: integer('readAt', { mode: 'timestamp_ms' }).notNull(),
  readErrors: text('readErrors', { mode: 'json' }).$type<ReadonlyArray<string>>(),
})
