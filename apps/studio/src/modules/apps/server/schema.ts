// The connected apps (connected-apps.md, Registration): one row per app, its manifest as read.
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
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

export const deliveryStatuses = ['pending', 'delivered', 'failed'] as const

export type DeliveryStatus = (typeof deliveryStatuses)[number]

/**
 * One asset sent to one destination of a connected app (connected-apps.md, Destinations). Its id is
 * the idempotency key the app sees on every attempt.
 */
export const assetDelivery = sqliteTable(
  'assetDelivery',
  {
    id: text('id').primaryKey(),
    appId: text('appId').notNull(),
    destinationId: text('destinationId').notNull(),
    /** The asset's folder, `<project>/<kind>/<name>`. */
    asset: text('asset').notNull(),
    status: text('status').$type<DeliveryStatus>().notNull(),
    attempts: integer('attempts').notNull(),
    nextAttemptAt: integer('nextAttemptAt', { mode: 'timestamp_ms' }),
    /** The app's reason for the last failed attempt, as it answered (cut to 500 characters). */
    lastError: text('lastError'),
    sentBy: text('sentBy')
      .notNull()
      .references(() => user.id),
    sentAt: integer('sentAt', { mode: 'timestamp_ms' }).notNull(),
    deliveredAt: integer('deliveredAt', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('assetDelivery_asset_idx').on(table.asset),
    index('assetDelivery_due_idx').on(table.status, table.nextAttemptAt),
  ],
)

/**
 * Where a job's or run's file goes once it lands (connected-apps.md, Destinations: job deliveries): the app and
 * destination its caller named, and the delivery started for it, once.
 */
export const jobDeliveryTarget = sqliteTable('jobDeliveryTarget', {
  jobId: text('jobId').primaryKey(),
  appId: text('appId').notNull(),
  destinationId: text('destinationId').notNull(),
  /** The file's folder, `<project>/<kind>/<name>`. */
  asset: text('asset').notNull(),
  requestedBy: text('requestedBy')
    .notNull()
    .references(() => user.id),
  deliveryId: text('deliveryId'),
  createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
})

/**
 * A person's place in an app (connected-apps.md, App store): allowed by the owner while the row exists, installed by
 * themselves while `installedAt` is set. The owner needs no row to install an approved app.
 */
export const appMember = sqliteTable(
  'appMember',
  {
    appId: text('appId')
      .notNull()
      .references(() => connectedApp.id, { onDelete: 'cascade' }),
    memberId: text('memberId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    allowedBy: text('allowedBy').notNull(),
    allowedAt: integer('allowedAt', { mode: 'timestamp_ms' }).notNull(),
    installedAt: integer('installedAt', { mode: 'timestamp_ms' }),
  },
  (table) => [primaryKey({ columns: [table.appId, table.memberId] })],
)
