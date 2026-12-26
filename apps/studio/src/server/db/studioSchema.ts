import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { PlayerUid } from '../../shared/kernel'

export const studioFavourites = sqliteTable(
  'studioFavourites',
  {
    uid: text('uid').$type<PlayerUid>().notNull(),
    assetPath: text('assetPath').notNull(),
    createdAt: text('createdAt')
      .notNull()
      .default(sql`datetime('now')`),
  },
  (table) => [primaryKey({ columns: [table.uid, table.assetPath] })],
)

export type StudioFavourite = typeof studioFavourites.$inferSelect
export type NewStudioFavourite = typeof studioFavourites.$inferInsert

/** Agent tokens (migration 0045, docs/specs/015-studio/agent-access.md): hashes only, never secrets. */
export const studioAgentTokens = sqliteTable(
  'studioAgentTokens',
  {
    id: text('id').primaryKey(),
    uid: text('uid').$type<PlayerUid>().notNull(),
    label: text('label').notNull(),
    accessHash: text('accessHash').notNull().unique(),
    accessExpiresAt: text('accessExpiresAt').notNull(),
    refreshHash: text('refreshHash').notNull().unique(),
    /** The refresh token this one replaced: presenting it again revokes the token. */
    previousRefreshHash: text('previousRefreshHash'),
    refreshExpiresAt: text('refreshExpiresAt').notNull(),
    createdAt: text('createdAt').notNull(),
    lastUsedAt: text('lastUsedAt'),
    revokedAt: text('revokedAt'),
    /** The revoker's uid hash, or `refresh-reuse`. */
    revokedBy: text('revokedBy'),
  },
  (table) => [
    index('idx_studioAgentTokens_uid').on(table.uid),
    index('idx_studioAgentTokens_previousRefreshHash').on(table.previousRefreshHash),
  ],
)

/** Sign-in requests (migration 0045): one `yarn studio auth login` waiting for approval. */
export const studioAgentLogins = sqliteTable(
  'studioAgentLogins',
  {
    id: text('id').primaryKey(),
    deviceCodeHash: text('deviceCodeHash').notNull(),
    userCode: text('userCode').notNull(),
    label: text('label').notNull(),
    /** The town and country the request came from; never its IP address. */
    askedFrom: text('askedFrom'),
    /** pending | approved | denied | spent; expired is derived from `expiresAt`. */
    status: text('status').notNull(),
    /** The approving (or denying) operator. */
    uid: text('uid').$type<PlayerUid>(),
    tokenId: text('tokenId'),
    createdAt: text('createdAt').notNull(),
    expiresAt: text('expiresAt').notNull(),
    decidedAt: text('decidedAt'),
  },
  (table) => [
    index('idx_studioAgentLogins_userCode').on(table.userCode),
    index('idx_studioAgentLogins_status_expiresAt').on(table.status, table.expiresAt),
  ],
)

/** The studio audit log (migration 0045): one row per audited change. */
export const studioAuditLog = sqliteTable(
  'studioAuditLog',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    actorKind: text('actorKind').notNull(),
    actorUid: text('actorUid').notNull(),
    actorLabel: text('actorLabel').notNull(),
    tokenId: text('tokenId'),
    action: text('action').notNull(),
    target: text('target').notNull(),
    /** JSON StudioAuditDetail. */
    detail: text('detail'),
  },
  (table) => [
    index('idx_studioAuditLog_target_at').on(table.target, table.at),
    index('idx_studioAuditLog_actorKind_at').on(table.actorKind, table.at),
  ],
)

export type StudioAgentTokenRow = typeof studioAgentTokens.$inferSelect
export type StudioAgentLoginRow = typeof studioAgentLogins.$inferSelect
export type StudioAuditRow = typeof studioAuditLog.$inferSelect
