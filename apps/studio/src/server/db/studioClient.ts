import { drizzle } from 'drizzle-orm/d1'
import * as schema from './studioSchema'
import { retryableD1 } from './withD1Retry'

export function createStudioDatabase(d1: D1Database) {
  return drizzle(retryableD1(d1), { schema })
}

export type StudioDatabase = ReturnType<typeof createStudioDatabase>
