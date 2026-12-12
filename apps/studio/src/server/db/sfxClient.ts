import { drizzle } from 'drizzle-orm/d1'
import { retryableD1 } from '../../shared/db/withD1Retry'
import * as schema from './sfxSchema'

export function createSfxDatabase(d1: D1Database) {
  return drizzle(retryableD1(d1), { schema })
}

export type SfxDatabase = ReturnType<typeof createSfxDatabase>
