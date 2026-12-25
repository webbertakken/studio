// Rules: architecture.md (The size of the database).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../test/telemetrySink'
import { type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'
import { database } from './database'
import {
  DATABASE_MOST,
  databaseSize,
  GROWTH_UNREMARKABLE,
  judgeGrowth,
  watchDatabaseSize,
} from './databaseSize'

const MB = 1_000_000

describe('judgeGrowth', () => {
  it('lets a day grow as the days before it did, however large the studio works', () => {
    const earlier = [900 * MB, 750 * MB, 600 * MB, 450 * MB]
    expect(judgeGrowth(1_100 * MB, earlier)).toEqual({
      grown: 200 * MB,
      usual: 150 * MB,
      isFarMore: false,
    })
  })

  it('finds a day that grew by far more', () => {
    const earlier = [630 * MB, 625 * MB, 620 * MB, 615 * MB]
    expect(judgeGrowth(630 * MB + GROWTH_UNREMARKABLE + 1, earlier).isFarMore).toBe(true)
    expect(judgeGrowth(630 * MB + GROWTH_UNREMARKABLE, earlier).isFarMore).toBe(false)
  })

  it('has nothing to compare on the first day', () => {
    expect(judgeGrowth(630 * MB, []).isFarMore).toBe(false)
  })
})

describe('watchDatabaseSize', () => {
  let studio: StudioWorker
  let sink: ReturnType<typeof installTelemetrySink>

  beforeAll(async () => {
    studio = await startStudioWorker()
  })
  afterAll(() => studio.dispose())
  beforeEach(async () => {
    sink = installTelemetrySink()
    await database(studio.env.STUDIO_DB).delete(databaseSize)
  })
  afterEach(() => sink.uninstall())

  /** The studio's database, which D1 says is `bytes` large. */
  const ofSize = (bytes: number) => {
    const sized = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get: (target, key) => {
          if (key === 'bind') return (...values: unknown[]) => sized(target.bind(...values))
          if (key === 'run')
            return async () => {
              const result = await target.run()
              return { ...result, meta: { ...result.meta, size_after: bytes } }
            }
          if (key === 'all') return () => target.all()
          if (key === 'raw') return () => target.raw()
          return undefined
        },
      })
    return database({
      prepare: (query: string) => sized(studio.env.STUDIO_DB.prepare(query)),
    } as unknown as D1Database)
  }

  const reports = () =>
    sink.entries.filter((entry) => entry.channel === 'incident').map((entry) => entry.message)

  it('writes down the size D1 answers with', async () => {
    const db = database(studio.env.STUDIO_DB)
    await watchDatabaseSize(db, new Date('2026-12-20T10:00:00Z'))
    const [row] = await db.select().from(databaseSize)
    expect(row?.day).toBe('2026-12-20')
    expect(row?.bytes).toBeGreaterThan(0)
    expect(reports()).toEqual([])
  })

  it('says once a day that the database is past 40 percent', async () => {
    const full = ofSize(DATABASE_MOST * 0.41)
    await watchDatabaseSize(full, new Date('2026-12-20T10:00:00Z'))
    await watchDatabaseSize(full, new Date('2026-12-20T10:05:00Z'))
    expect(reports()).toEqual(['the database is filling up; at its most, every write fails'])
    await watchDatabaseSize(full, new Date('2026-12-21T10:00:00Z'))
    expect(reports()).toHaveLength(2)
  })

  it('says once a day that it grew by far more than usual', async () => {
    await watchDatabaseSize(ofSize(620 * MB), new Date('2026-12-18T23:55:00Z'))
    await watchDatabaseSize(ofSize(630 * MB), new Date('2026-12-19T23:55:00Z'))
    await watchDatabaseSize(ofSize(640 * MB), new Date('2026-12-20T09:00:00Z'))
    expect(reports()).toEqual([])
    await watchDatabaseSize(ofSize(740 * MB), new Date('2026-12-20T09:05:00Z'))
    await watchDatabaseSize(ofSize(840 * MB), new Date('2026-12-20T09:10:00Z'))
    expect(reports()).toEqual(['the database grew by far more than in a usual day'])
  })
})
