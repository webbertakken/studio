// The team's own tables (team.md): invites and the audit log.
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'
import type { Role } from '../../../shared/roles'

/** An invite is a link for one e-mail, valid 7 days, used once, revocable; only its hash is kept. */
export const invite = sqliteTable(
  'invite',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    role: text('role').$type<Role>().notNull(),
    tokenHash: text('tokenHash').notNull().unique(),
    invitedBy: text('invitedBy')
      .notNull()
      .references(() => user.id),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
    usedAt: integer('usedAt', { mode: 'timestamp_ms' }),
    usedBy: text('usedBy').references(() => user.id),
    revokedAt: integer('revokedAt', { mode: 'timestamp_ms' }),
  },
  (table) => [index('invite_email_idx').on(table.email)],
)

export const auditActions = [
  'invite.created',
  'invite.revoked',
  'member.admitted',
  'member.role_changed',
  'member.removed',
  'app.added',
  'app.approved',
  'app.disabled',
  'app.enabled',
  'app.removed',
  'app.secret_rotated',
  'app.member_allowed',
  'app.member_withdrawn',
  'app.installed',
  'app.uninstalled',
  'delivery.sent',
  'delivery.attempted',
  'review.accepted',
  'review.rejected',
  'review.undone',
] as const

export type AuditAction = (typeof auditActions)[number]

/** Who changed what, when; never a secret or a prompt (team.md, Audit log). */
export const auditEntry = sqliteTable(
  'auditEntry',
  {
    id: text('id').primaryKey(),
    action: text('action').$type<AuditAction>().notNull(),
    actorId: text('actorId').references(() => user.id),
    subjectId: text('subjectId'),
    detail: text('detail', { mode: 'json' }).$type<Readonly<Record<string, string>>>().notNull(),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('auditEntry_createdAt_idx').on(table.createdAt)],
)
