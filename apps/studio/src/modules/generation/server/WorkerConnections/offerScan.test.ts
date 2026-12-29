// Rules: worker-pool.md ("Dispatch"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { createRepository, type WorkerConnectionsRepository } from './repository'
import { capabilities } from './test/testHarness'

let studio: StudioWorker
let repository: WorkerConnectionsRepository

const queue = (id: string, model: string | null, queuedAt: string) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind, queuedAt)
     VALUES (?, 'poker', 'queued', ?, 0, 'image', ?)`,
  )
    .bind(id, model, queuedAt)
    .run()

const offered = async (notNow: readonly string[]) =>
  (await repository.findQueuedJobForWorker(capabilities(), { notNow, last: [] }, () => false))
    ?.id ?? null

beforeAll(async () => {
  studio = await startStudioWorker()
  repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
})

beforeEach(() => studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs').run())

afterAll(() => studio.dispose())

describe('a queue led by jobs of a model the machine is not offered', () => {
  it('gives the machine the job behind them, however many there are', async () => {
    await studio.env.STUDIO_DB.exec(
      `WITH RECURSIVE song(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM song WHERE n < 60) INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind, queuedAt) SELECT 'song-' || n, 'poker', 'queued', 'song-model', 0, 'image', '2026-12-25T00:00:00.000Z' FROM song`,
    )
    await queue('picture', 'picture-model', '2026-12-25T01:00:00.000Z')

    expect(await offered(['song-model'])).toBe('picture')
  })

  it('still reaches a job that names no model', async () => {
    await queue('unnamed', null, '2026-12-25T00:00:00.000Z')

    expect(await offered(['song-model'])).toBe('unnamed')
  })

  it('leaves the oldest first when nothing is withheld', async () => {
    await queue('newer', 'picture-model', '2026-12-25T01:00:00.000Z')
    await queue('older', 'song-model', '2026-12-25T00:00:00.000Z')

    expect(await offered([])).toBe('older')
  })
})
