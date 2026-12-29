// Rules: worker-pool.md ("Stale claims"): what a machine that comes back costs, however much it has made.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { releaseClaimsHeldBy, settleStaleClaimsHeldBy } from './candidateSelection'

const MADE = 1500
/** A few rows per job that is claimed now, never the jobs the machine has made. */
const MOST_ROWS = 50

const NOW = Date.parse('2026-12-29T04:00:00.000Z')
const AN_HOUR_AGO = '2026-12-29T03:00:00.000Z'
const A_WEEK_AGO = '2026-12-22T04:00:00.000Z'

let studio: StudioWorker

const claimed = (id: string, workerId: string, claimedAt: string) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, claimedBy, claimedAt) VALUES (?, 'runs', 'claimed', ?, ?)`,
  ).bind(id, workerId, claimedAt)

beforeAll(async () => {
  studio = await startStudioWorker()
  await studio.env.STUDIO_DB.batch([
    studio.env.STUDIO_DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MADE})
       INSERT INTO graphicsJobs (id, gameId, status, claimedBy, claimedAt)
       SELECT 'made-' || i, 'runs', 'done', 'w-1', '${AN_HOUR_AGO}' FROM n`,
    ),
    claimed('lost', 'w-1', AN_HOUR_AGO),
    claimed('long-lost', 'w-1', A_WEEK_AGO),
    claimed('of-another', 'w-2', AN_HOUR_AGO),
  ])
})

afterAll(async () => {
  await studio.dispose()
})

describe('the cost of the claims a machine left', () => {
  it('is that of the jobs claimed now, not of all it has made', async () => {
    const { cost, db } = countedDatabase(studio.env.STUDIO_DB)

    const settled = await settleStaleClaimsHeldBy(createGraphicsDatabase(db), 'w-1', NOW)

    expect(settled.requeued.map(({ jobId }) => jobId)).toEqual(['lost'])
    expect(settled.failed).toEqual(['long-lost'])
    expect(cost.rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so when the machine is deleted', async () => {
    await studio.env.STUDIO_DB.batch([claimed('held', 'w-1', AN_HOUR_AGO)])
    const { cost, db } = countedDatabase(studio.env.STUDIO_DB)

    const released = await releaseClaimsHeldBy(createGraphicsDatabase(db), 'w-1')

    expect(released.map(({ jobId }) => jobId)).toEqual(['held'])
    expect(cost.rows).toBeLessThan(MOST_ROWS)
  })
})
