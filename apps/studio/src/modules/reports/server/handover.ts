/**
 * How a report gets to Reflex (docs/specs/012-reports/reports.md, On its way). It is written down first and handed over
 * after, so that it is never lost: what Reflex does not take is tried again by the clock, for as long as it takes.
 */
import { asc, eq, lte } from 'drizzle-orm'
import { type Database, database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import type { StudioEnv } from '../../../server/env'
import { MINUTE_MS, SECOND_MS } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { type Reflex, reflexOf } from './reflex'
import { sentReport } from './schema'

/** How long after each failed try the next one comes, in minutes; the last one goes on. */
const WAITS_MINUTES = [1, 5, 15, 60, 360] as const

/** How many go out in one run of the clock: each may carry a picture of 1 MB. */
const AT_ONCE = 10

const waitAfter = (tries: number, asked: number | null): number =>
  asked === null
    ? (WAITS_MINUTES[Math.min(tries, WAITS_MINUTES.length - 1)] ?? 360) * MINUTE_MS
    : asked * SECOND_MS

/** Reflex is away or full: that passes by itself. Anything else needs a person. */
const passes = (status: number): boolean => status === 0 || status === 429 || status >= 500

const handOne = async (db: Database, reflex: Reflex, id: string, now: Date): Promise<boolean> => {
  const row = await db
    .select({ whole: sentReport.whole, tries: sentReport.tries })
    .from(sentReport)
    .where(eq(sentReport.id, id))
    .get()
  if (!row) return true

  const handed = await reflex.hand(row.whole)
  if ('number' in handed) {
    await db.delete(sentReport).where(eq(sentReport.id, id))
    telemetry.trace('reports', 'a report was handed over', { report: id, number: handed.number })
    return true
  }
  const tryAt = new Date(now.getTime() + waitAfter(row.tries, handed.after))
  await db
    .update(sentReport)
    .set({ tries: row.tries + 1, tryAt })
    .where(eq(sentReport.id, id))
  const fields = { report: id, status: handed.status, why: handed.refused, tries: row.tries + 1 }
  if (passes(handed.status)) telemetry.transient('reports', 'a report waits for Reflex', fields)
  else telemetry.incident('reports', 'Reflex refuses a report, which waits in the studio', fields)
  return false
}

export const Handover = {
  /** How long a report that just came in is left to the request that brought it. */
  FIRST_WAIT_MS: MINUTE_MS,

  /** Hands over one that just came in. */
  now: async (env: StudioEnv, id: string, now: Date): Promise<void> => {
    const reflex = reflexOf(env)
    if (reflex) await handOne(database(retryableD1(env.STUDIO_DB)), reflex, id, now)
  },

  /** Hands over all that are due; once Reflex is away the others wait for the next run. */
  onTheClock: async (env: StudioEnv, now: Date): Promise<void> => {
    const db = database(retryableD1(env.STUDIO_DB))
    const due = await db
      .select({ id: sentReport.id })
      .from(sentReport)
      .where(lte(sentReport.tryAt, now))
      .orderBy(asc(sentReport.tryAt))
      .limit(AT_ONCE)
    if (due.length === 0) return
    const reflex = reflexOf(env)
    if (!reflex) {
      telemetry.degraded('reports', 'reports wait, for this studio names no Reflex', {
        waiting: due.length,
      })
      return
    }
    for (const { id } of due) await handOne(db, reflex, id, now)
  },
} as const
