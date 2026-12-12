import { drizzle } from 'drizzle-orm/d1'
import * as schema from './sfxSchema'
import { retryableD1 } from './withD1Retry'

export function createSfxDatabase(d1: D1Database) {
  return drizzle(retryableD1(d1), { schema })
}

export type SfxDatabase = ReturnType<typeof createSfxDatabase>
