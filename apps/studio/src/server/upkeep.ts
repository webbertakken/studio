// What the studio's clock does for the database (architecture.md, The size of the database): it clears what has had
// its time and looks at the size. One part that fails is reported and stops none of the others.
import { lt } from 'drizzle-orm'
import { WorkerRegistrationStore } from '../modules/generation/server/workerRegistrations'
import { WordsTasks } from '../modules/words/server/wordsTasks'
import { DAY_MS } from '../shared/kernel'
import { telemetry } from '../shared/telemetry'
import { session, signInLinkMail, verification } from './auth/schema'
import { type Database, database } from './db/database'
import { watchDatabaseSize } from './db/databaseSize'
import { createGraphicsDatabase } from './db/graphicsClient'

/** Clears sign-ins that were begun and never ended, sessions that ended, and the count of links mailed a day ago. */
export const clearSignIns = async (db: Database, now: Date): Promise<number> => {
  const cleared = await db.batch([
    db.delete(verification).where(lt(verification.expiresAt, now)),
    db.delete(session).where(lt(session.expiresAt, now)),
    db.delete(signInLinkMail).where(lt(signInLinkMail.askedAt, new Date(now.getTime() - DAY_MS))),
  ])
  return cleared.reduce((rows, { meta }) => rows + meta.changes, 0)
}

export const runUpkeep = async (binding: D1Database, now: Date): Promise<void> => {
  const db = database(binding)
  const parts = {
    'sign-ins': async () => {
      const rows = await clearSignIns(db, now)
      if (rows > 0) telemetry.trace('auth', 'old sign-ins cleared', { rows })
    },
    'requests to join': async () => {
      const rows = await new WorkerRegistrationStore(createGraphicsDatabase(binding)).clearOld(now)
      if (rows > 0) telemetry.trace('workers', 'old requests to join cleared', { rows })
    },
    words: async () => {
      const rows = await WordsTasks.clearOld(db, new Date(now.getTime() - 30 * DAY_MS))
      if (rows > 0) telemetry.trace('words', 'old words cleared', { rows })
    },
    size: () => watchDatabaseSize(db, now),
  }
  for (const [part, run] of Object.entries(parts)) {
    try {
      await run()
    } catch (error) {
      telemetry.degraded('d1', 'a part of the upkeep failed; the next run tries again', {
        part,
        error,
      })
    }
  }
}
