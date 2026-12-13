import { sql } from 'drizzle-orm'
import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core'

// Re-export shared studio tables
export { studioFavourites } from './studioSchema'

export const studioMusicJobs = sqliteTable(
  'studioMusicJobs',
  {
    id: text('id').primaryKey(),
    game: text('game').notNull(),
    prompt: text('prompt').notNull(),
    tags: text('tags'),
    mood: text('mood'),
    duration: integer('duration'),
    status: text('status').notNull().default('pending'),
    taskId: text('taskId'),
    audioUrl: text('audioUrl'),
    assetKey: text('assetKey'),
    error: text('error'),
    createdAt: text('createdAt')
      .notNull()
      .default(sql`datetime('now')`),
    updatedAt: text('updatedAt')
      .notNull()
      .default(sql`datetime('now')`),
    createdBy: text('createdBy').notNull(),
    /** A registry `music` model run on a studio worker; null for Suno (migration 0010). */
    model: text('model'),
    /** The latest take's seed (a worker job); null for Suno. */
    seed: integer('seed'),
    /** Every option the take was asked with (`SongSettings`), so it can be made again; null for Suno. */
    settingsJson: text('settingsJson'),
    /** What the model planned for the take (`SongMeta`), kept once it lands; null before, and for Suno. */
    planJson: text('planJson'),
  },
  (table) => [
    index('idx_music_jobs_game').on(table.game),
    index('idx_music_jobs_status').on(table.status),
  ],
)

export type StudioMusicJob = typeof studioMusicJobs.$inferSelect
