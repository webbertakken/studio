// Review (information-architecture.md, Review): one row per asset sent to review, in its project's
// queue, until a reviewer accepts or rejects it; an undo puts it back to wait.
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { user } from '../../../server/auth/schema'

export const reviewStatuses = ['waiting', 'accepted', 'rejected'] as const

export type ReviewStatus = (typeof reviewStatuses)[number]

export const reviewItem = sqliteTable(
  'reviewItem',
  {
    id: text('id').primaryKey(),
    /** `<project>/<kind>/<name>`, as deliveries name it. */
    asset: text('asset').notNull(),
    /** The queue: the asset's project. */
    project: text('project').notNull(),
    kind: text('kind').notNull(),
    /** What the asset was made from, shown beneath it. */
    title: text('title').notNull(),
    model: text('model'),
    status: text('status').$type<ReviewStatus>().notNull(),
    sentBy: text('sentBy')
      .notNull()
      .references(() => user.id),
    sentAt: integer('sentAt', { mode: 'timestamp_ms' }).notNull(),
    decidedBy: text('decidedBy').references(() => user.id),
    decidedAt: integer('decidedAt', { mode: 'timestamp_ms' }),
    reason: text('reason'),
  },
  (table) => [
    index('reviewItem_queue_idx').on(table.project, table.status, table.sentAt),
    index('reviewItem_asset_idx').on(table.asset),
  ],
)
