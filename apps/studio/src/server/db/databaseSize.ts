// The size of the studio's one database (architecture.md, The size of the database): D1 stops at 10 GB, and then no
// run, no song and no sign-in is written. Each look writes the size down for its day, and says so once a day when the
// database is too full or grew by far more than it does.
import { and, desc, eq, lt } from 'drizzle-orm'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { CalendarDate, DAY_MS } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'
import type { Database } from './database'

/** The most a D1 database holds, in bytes. */
export const DATABASE_MOST = 10_000_000_000

/** The share of it at which the studio says so: early enough to look for the cause at leisure. */
const FULL_SHARE = 0.4

/** A day's growth that is never remarkable, in bytes. */
export const GROWTH_UNREMARKABLE = 100_000_000

/** How many times the usual day's growth is far more than usual. */
const GROWTH_FACTOR = 5

/** The days the usual growth is read from, and those kept. */
const DAYS_COMPARED = 14
const DAYS_KEPT = 90

export const databaseSize = sqliteTable('databaseSize', {
  /** The UTC day, `YYYY-MM-DD`. */
  day: text('day').primaryKey(),
  /** The size at the last look of the day. */
  bytes: integer('bytes').notNull(),
  fullReported: integer('fullReported', { mode: 'boolean' }).notNull().default(false),
  growthReported: integer('growthReported', { mode: 'boolean' }).notNull().default(false),
})

const medianOf = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

export type GrowthJudgement = {
  readonly grown: number
  readonly usual: number
  readonly isFarMore: boolean
}

/** Today's growth against the usual day's. `earlier` are the sizes at the end of the days before, latest first. */
export const judgeGrowth = (bytes: number, earlier: readonly number[]): GrowthJudgement => {
  const grown = bytes - (earlier[0] ?? bytes)
  const usual = medianOf(
    earlier.slice(0, -1).map((size, index) => size - (earlier[index + 1] ?? size)),
  )
  return {
    grown,
    usual,
    isFarMore: grown > Math.max(GROWTH_UNREMARKABLE, usual * GROWTH_FACTOR),
  }
}

/** Marks a report as made today; false when it was made already. */
const firstToday = async (
  db: Database,
  day: string,
  report: 'fullReported' | 'growthReported',
): Promise<boolean> =>
  (
    await db
      .update(databaseSize)
      .set({ [report]: true })
      .where(and(eq(databaseSize.day, day), eq(databaseSize[report], false)))
      .returning({ day: databaseSize.day })
  ).length > 0

/** Looks at the size once: writes it down, and reports what is wrong with it. D1 tells it with every answer. */
export const watchDatabaseSize = async (db: Database, now: Date): Promise<void> => {
  const day = CalendarDate.fromEpochMs(now.getTime())
  const kept = CalendarDate.fromEpochMs(now.getTime() - DAYS_KEPT * DAY_MS)
  const { meta } = await db.delete(databaseSize).where(lt(databaseSize.day, kept)).run()
  const bytes = meta.size_after
  await db
    .insert(databaseSize)
    .values({ day, bytes })
    .onConflictDoUpdate({ target: databaseSize.day, set: { bytes } })
  const earlier = await db
    .select({ bytes: databaseSize.bytes })
    .from(databaseSize)
    .where(lt(databaseSize.day, day))
    .orderBy(desc(databaseSize.day))
    .limit(DAYS_COMPARED)

  const share = bytes / DATABASE_MOST
  if (share > FULL_SHARE && (await firstToday(db, day, 'fullReported')))
    telemetry.incident('d1', 'the database is filling up; at its most, every write fails', {
      bytes,
      most: DATABASE_MOST,
      percent: Math.round(share * 100),
    })
  const { grown, usual, isFarMore } = judgeGrowth(
    bytes,
    earlier.map((one) => one.bytes),
  )
  if (isFarMore && (await firstToday(db, day, 'growthReported')))
    telemetry.incident('d1', 'the database grew by far more than in a usual day', {
      bytes,
      grown,
      usual,
    })
}
