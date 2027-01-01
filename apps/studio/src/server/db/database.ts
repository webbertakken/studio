import { drizzle } from 'drizzle-orm/d1'
import * as schema from './schema'
import { retryableD1 } from './withD1Retry'

export const database = (binding: D1Database) => drizzle(retryableD1(binding), { schema })

export type Database = ReturnType<typeof database>
