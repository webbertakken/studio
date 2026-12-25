// Rules: generation-queue.md ("Trying again"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { createRepository, type WorkerConnectionsRepository } from './repository'
import { capabilities } from './test/testHarness'

const JOB = { jobId: 'song-1', gameId: 'poker' }

let studio: StudioWorker
let repository: WorkerConnectionsRepository

const run = (sql: string, ...values: unknown[]) =>
  studio.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const stateOf = () =>
  studio.env.STUDIO_DB.prepare('SELECT status, retryAt FROM graphicsJobs').first()

const offered = async () =>
  (await repository.findQueuedJobForWorker('w1', capabilities(), [], () => false))?.id ?? null

const failedTimes = (attempts: number, retryable = true) =>
  repository.failJob({
    ...JOB,
    error: 'no space left on the disk',
    retryable,
    previousAttempts: attempts - 1,
    maxAttempts: 3,
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
})

beforeEach(async () => {
  await run('DELETE FROM graphicsJobs')
  await run(
    `INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind) VALUES (?, ?, 'queued', 'm', 0, 'image')`,
    JOB.jobId,
    JOB.gameId,
  )
})

afterAll(() => studio.dispose())

describe('a job that ran out of attempts in a row', () => {
  it('is offered to no machine until its next try is due, then again', async () => {
    await failedTimes(2)
    expect(await offered()).toBe(JOB.jobId)

    await failedTimes(3)
    expect(await offered()).toBeNull()

    await run("UPDATE graphicsJobs SET retryAt = '2026-01-01T00:00:00.000Z'")
    expect(await offered()).toBe(JOB.jobId)
  })

  it('waits no more once a machine takes it', async () => {
    await failedTimes(3)
    await repository.claimJobForWorker({ ...JOB, workerId: 'w-1' })
    expect(await stateOf()).toEqual({ status: 'claimed', retryAt: null })
  })

  it('is not kept when no machine could ever do it', async () => {
    await failedTimes(1, false)
    expect(await stateOf()).toEqual({ status: 'failed', retryAt: null })
  })
})
