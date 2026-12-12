import { drizzle } from 'drizzle-orm/d1'
import * as schema from './musicSchema'
import { retryableD1 } from './withD1Retry'

export function createMusicDatabase(d1: D1Database) {
  return drizzle(retryableD1(d1), { schema })
}

export type MusicDatabase = ReturnType<typeof createMusicDatabase>
