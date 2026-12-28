// Rules: playground.md (Image, Reading): what Home and Make read costs what they show, however long the thread is.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { PlaygroundRepository } from './repository'

const MADE = 1500
const NEWEST = 60
/** About eleven rows per picture shown, whatever the thread holds: read whole, this one costs 3,000. */
const MOST_ROWS = 1000

let worker: StudioWorker

/** `STUDIO_DB`, counting the rows its reads cost. */
const counted = (db: D1Database) => {
  const cost = { rows: 0 }
  const counting = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get: (target, name) => {
        if (name === 'bind') return (...values: unknown[]) => counting(target.bind(...values))
        if (name !== 'all') {
          const own: unknown = Reflect.get(target, name)
          return own
        }
        return async () => {
          const result = await target.all()
          cost.rows += result.meta.rows_read
          return result
        }
      },
    })
  return { cost, db: { prepare: (sql: string) => counting(db.prepare(sql)) } }
}

beforeAll(async () => {
  worker = await startStudioWorker()
  // One picture a minute; every hundredth is a change of the one before it.
  await worker.env.STUDIO_DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MADE})
     INSERT INTO studioPlaygroundImages (id, uid, parentId, origin, prompt, status, createdAt)
     SELECT 'pic-' || i, 'webber', CASE WHEN i % 100 = 0 THEN 'pic-' || (i - 1) END, 'generate', 'a picture',
       CASE WHEN i = 7 THEN 'failed' ELSE 'done' END,
       strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || i || ' minutes') FROM n`,
  ).run()
})

afterAll(async () => {
  await worker.dispose()
})

describe('the cost of the newest works', () => {
  it('is that of the pictures it answers, not of the thread', async () => {
    const { cost, db } = counted(worker.env.STUDIO_DB)
    const images = await new PlaygroundRepository(db).newestWorks(aPlayerUid('webber'), {
      newest: NEWEST,
      holding: 'pic-200',
    })
    expect(images.map((image) => image.id)).toEqual([
      'pic-7',
      'pic-199',
      'pic-200',
      ...Array.from({ length: NEWEST }, (_, index) => `pic-${MADE - NEWEST + 1 + index}`),
    ])
    expect(cost.rows).toBeLessThan(MOST_ROWS)
  })
})
