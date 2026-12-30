// Rules: generation-queue.md ("Reading the queue"): what it costs to count the whole queue, however wide its jobs are.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { JobCount } from '../../../../shared/types/worker'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const MADE = 1500
/**
 * Two rows a job: its entry in the index, and its project looked up among the private ones, which D1 counts as a row
 * too. The job itself, with its words, is the third. The rest is what signing the caller in reads.
 */
const MOST_ROWS = 2 * MADE + 50

let worker: StudioWorker
let cookie: string

/** What `GET /jobs/counts` answers, and the rows it reads. */
const counted = async (query = '') => {
  const { cost, db } = countedDatabase(worker.env.STUDIO_DB)
  const { env } = worker
  const whole = env.STUDIO_DB
  Object.assign(env, { STUDIO_DB: db })
  const answer = await worker
    .request(`/api/v1/generation/jobs/counts${query}`, { cookie })
    .finally(() => {
      Object.assign(env, { STUDIO_DB: whole })
    })
  const { counts } = await answer.json<{ counts: JobCount[] }>()
  return { counts, rows: cost.rows }
}

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
  await worker.env.STUDIO_DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MADE})
     INSERT INTO graphicsJobs (id, gameId, status, lastWorkerId, resolvedAt)
     SELECT 'made-' || i, 'game-' || (i % 3), iif(i % 10 = 0, 'failed', 'done'), 'w-' || (i % 2),
       iif(i % 20 = 0, '2026-12-29T03:00:00.000Z', NULL) FROM n`,
  ).run()
})

afterAll(async () => {
  await worker.dispose()
})

describe('the cost of counting the queue', () => {
  it('is that of an index, never of the jobs themselves', async () => {
    const { counts, rows } = await counted()

    expect(counts.reduce((sum, { jobs }) => sum + jobs, 0)).toBe(MADE - MADE / 20)
    expect(rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so with the resolved failures', async () => {
    const { counts, rows } = await counted('?resolved=include')

    expect(counts.reduce((sum, { jobs }) => sum + jobs, 0)).toBe(MADE)
    expect(rows).toBeLessThan(MOST_ROWS)
  })
})
