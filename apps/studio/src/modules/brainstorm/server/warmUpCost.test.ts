// Rules: brainstorming.md (Speed, Warm on arrival): what it costs to ask whether the workers are warm.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BRAINSTORM_GAME_ID, WARM_UP_GAME_ID } from '../../../shared/brainstorm/limits'
import { countedDatabase } from '../../../test/worker/countedDatabase'
import { type StudioWorker, startStudioWorker } from '../../../test/worker/studioWorker'
import { PictureRepository } from './pictureRepository'

const MADE = 1500
/** The jobs that changed lately, never all that were ever made. */
const MOST_ROWS = 10

let worker: StudioWorker

const changedWithin = async (seconds: number) => {
  const { cost, db } = countedDatabase(worker.env.STUDIO_DB)
  const changed = await new PictureRepository(db).jobChangedWithin(seconds)
  return { changed, rows: cost.rows }
}

const jobChanged = (id: string, gameId: string, secondsAgo: number) =>
  worker.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, updatedAt)
     VALUES (?, ?, 'done', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?))`,
  )
    .bind(id, gameId, `-${secondsAgo} seconds`)
    .run()

beforeAll(async () => {
  worker = await startStudioWorker()
  await worker.env.STUDIO_DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MADE})
     INSERT INTO graphicsJobs (id, gameId, status, updatedAt)
     SELECT 'made-' || i, iif(i % 2, '${BRAINSTORM_GAME_ID}', '${WARM_UP_GAME_ID}'), 'done', '2026-11-18T03:00:00.000Z' FROM n`,
  ).run()
})

afterAll(async () => {
  await worker.dispose()
})

describe('the cost of asking whether the workers are warm', () => {
  it('is that of the jobs that changed lately, of any project, not of every picture ever made', async () => {
    await jobChanged('elsewhere', 'vehicle-td', 5)

    const { changed, rows } = await changedWithin(240)

    expect(changed).toBe(false)
    expect(rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so when one of them is a picture', async () => {
    await jobChanged('lately', BRAINSTORM_GAME_ID, 30)

    const { changed, rows } = await changedWithin(240)

    expect(changed).toBe(true)
    expect(rows).toBeLessThan(MOST_ROWS)
  })
})
