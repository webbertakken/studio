// A choice as its row holds it: the pool and what was made more of are JSON.
import { type SQL, sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { SoundChoice } from '../../../shared/audition/soundChoice'
import { parseStored } from '../../../shared/storedJson'
import type { auditionSound } from './schema'

export const storedChoiceOf = ({
  pool,
  more,
  settled,
}: Pick<typeof auditionSound.$inferSelect, 'pool' | 'more' | 'settled'>): SoundChoice =>
  SoundChoice.stored.parse({ pool: parseStored(pool), more: parseStored(more), settled })

/**
 * Whether a row takes a choice that was made on `revision`: it stands at that one, or it holds this very choice since.
 * A person whose answer got lost sends the same choice again, and it is still theirs.
 */
export const takesChoice = (stands: SQLiteColumn, revision: number, isSame: SQL | undefined): SQL =>
  sql`(${stands} = ${revision} or (${stands} = ${revision + 1} and ${isSame}))`
