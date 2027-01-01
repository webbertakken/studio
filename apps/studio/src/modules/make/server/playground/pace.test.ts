// Rules: playground.md (Pace).
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decodeValue } from '../../../../shared/kernel/testing'
import { Pace } from '../../../../shared/types/pace'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { paceRoutes } from './pace'
import type { PlaygroundApp } from './types'

const FINISHED = 2000
const WAITING = 300

let worker: StudioWorker

const askPace = async (query: string) => {
  const { cost, db } = countedDatabase(worker.env.STUDIO_DB)
  const app = new Hono<PlaygroundApp>().route('/', paceRoutes)
  const response = await app.request(`/pace${query}`, {}, { STUDIO_DB: db })
  return { response, cost }
}

beforeAll(async () => {
  worker = await startStudioWorker()
  // A long past of runs of a minute, then eleven of 20 seconds; another model's runs go on all the while.
  await worker.env.STUDIO_DB.batch([
    worker.env.STUDIO_DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${FINISHED})
       INSERT INTO graphicsJobs (id, gameId, status, model, startedAt, completedAt)
       SELECT 'done-' || i, 'g', 'done', CASE WHEN i % 2 = 0 THEN 'flux' ELSE 'songs' END,
         strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (i * 2) || ' minutes'),
         strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (i * 2) || ' minutes',
           CASE WHEN i > ${FINISHED - 22} THEN '+20 seconds' ELSE '+60 seconds' END)
       FROM n`,
    ),
    worker.env.STUDIO_DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${WAITING})
       INSERT INTO graphicsJobs (id, gameId, status, model) SELECT 'waits-' || i, 'g', 'queued', 'flux' FROM n`,
    ),
  ])
})

afterAll(async () => {
  await worker.dispose()
})

describe('GET /pace', () => {
  it('times the newest runs of the models asked, and no other', async () => {
    const { response } = await askPace('?model=flux&model=never-ran')
    expect(decodeValue(Pace.decode, await response.json())).toEqual({
      waiting: Pace.MOST_COUNTED,
      secondsByModel: { flux: 20 },
    })
  })

  it('reads a handful of rows, however many runs are finished or wait', async () => {
    const { cost } = await askPace('?model=flux&model=songs')
    expect(cost.rows).toBeLessThan(Pace.MOST_COUNTED + 30)
  })

  it('refuses a long list of models', async () => {
    const many = Array.from({ length: 9 }, (_, index) => `model=m${index}`).join('&')
    expect((await askPace(`?${many}`)).response.status).toBe(400)
  })
})
