import { drizzle } from 'drizzle-orm/d1'
import * as schema from './graphicsSchema'
import { retryableD1 } from './withD1Retry'

export function createGraphicsDatabase(d1: D1Database) {
  return drizzle(retryableD1(d1), { schema })
}

export type GraphicsDatabase = ReturnType<typeof createGraphicsDatabase>
