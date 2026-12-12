import { sql } from 'drizzle-orm'
import { sqliteTable, text, real, index, integer } from 'drizzle-orm/sqlite-core'

// Re-export shared studio tables
export { studioFavourites } from '../../shared/db/schema'

export const studioSfxJobs = sqliteTable(
  'studioSfxJobs',
  {
    id: text('id').primaryKey(),
    game: text('game').notNull(),
    prompt: text('prompt').notNull(),
    duration: real('duration'),
    status: text('status').notNull().default('pending'),
    assetKey: text('assetKey'),
    audioUrl: text('audioUrl'),
    error: text('error'),
    createdAt: text('createdAt')
      .notNull()
      .default(sql`datetime('now')`),
    updatedAt: text('updatedAt')
      .notNull()
      .default(sql`datetime('now')`),
    createdBy: text('createdBy').notNull(),
    /** A registry `sound` model run on a studio worker; null for ElevenLabs (migration 0087). */
    model: text('model'),
    /** The latest take's seed (a worker job); null for ElevenLabs. */
    seed: integer('seed'),
    /** Whether the latest take loops (a worker job); null for ElevenLabs. */
    loop: integer('loop', { mode: 'boolean' }),
  },
  (table) => [
    index('idx_sfx_jobs_game').on(table.game),
    index('idx_sfx_jobs_status').on(table.status),
  ],
)

export type StudioSfxJob = typeof studioSfxJobs.$inferSelect
export type NewStudioSfxJob = typeof studioSfxJobs.$inferInsert
