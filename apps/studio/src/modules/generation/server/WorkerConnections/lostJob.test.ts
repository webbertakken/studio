// Rules: worker-pool.md ("A job that takes its machine down"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { ANY_MODEL } from './candidateSelection'
import { createRepository, type WorkerConnectionsRepository } from './repository'
import { capabilities } from './test/testHarness'

const JOB = { jobId: 'picture-1', gameId: 'poker' }

let studio: StudioWorker
let repository: WorkerConnectionsRepository
let attempts: number

const stateOf = () =>
  studio.env.STUDIO_DB.prepare('SELECT status, losses, lastError FROM graphicsJobs').first<{
    status: string
    losses: number
    lastError: string | null
  }>()

/** `workerId` takes the job, and its socket closes while it makes it. */
const heldUntilClosed = async (workerId: string, isLost: boolean) => {
  await repository.claimJobForWorker({ ...JOB, workerId })
  await repository.releaseClaim({
    ...JOB,
    workerId,
    previousAttempts: attempts,
    maxAttempts: 3,
    reason: 'worker disconnected',
    isLost,
  })
  attempts += 1
}

const offered = async () =>
  (await repository.findQueuedJobForWorker(capabilities(), ANY_MODEL, () => false))?.id ?? null

beforeAll(async () => {
  studio = await startStudioWorker()
  repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
})

beforeEach(async () => {
  attempts = 0
  await studio.env.STUDIO_DB.batch([
    studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs'),
    studio.env.STUDIO_DB.prepare(
      `INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind) VALUES (?, ?, 'queued', 'm', 0, 'image')`,
    ).bind(JOB.jobId, JOB.gameId),
  ])
})

afterAll(() => studio.dispose())

describe('a job whose machine went away without a word', () => {
  it('goes to another machine the first time', async () => {
    await heldUntilClosed('w-1', true)

    expect(await stateOf()).toMatchObject({ status: 'queued', losses: 1 })
    expect(await offered()).toBe(JOB.jobId)
  })

  it.each([
    ['another machine', 'w-2'],
    ['the same machine', 'w-1'],
  ])('ends the second time, when it took %s down too', async (_whose, second) => {
    await heldUntilClosed('w-1', true)
    await heldUntilClosed(second, true)

    expect(await stateOf()).toMatchObject({ status: 'failed', losses: 2 })
    expect((await stateOf())?.lastError).toContain('Retry')
    expect(await offered()).toBeNull()
  })

  it('is not held against machines that said goodbye', async () => {
    await heldUntilClosed('w-1', true)
    await heldUntilClosed('w-2', false)

    expect(await stateOf()).toMatchObject({ status: 'queued', losses: 1 })
  })
})

describe('the machine that is back with the job it seemed to have lost', () => {
  it('goes on with it, though the job had ended for that', async () => {
    await heldUntilClosed('w-1', true)
    await heldUntilClosed('w-2', true)

    expect(await repository.giveClaimBack({ jobId: JOB.jobId, workerId: 'w-2' })).toMatchObject({
      jobId: JOB.jobId,
      attempts: 1,
    })
    expect(await stateOf()).toEqual({ status: 'claimed', losses: 1, lastError: null })
  })

  it.each<[string, () => Promise<unknown>]>([
    [
      'failed for a reason of its own',
      async () => {
        await repository.claimJobForWorker({ ...JOB, workerId: 'w-1' })
        await repository.failJob({
          ...JOB,
          workerId: 'w-1',
          error: 'no such model',
          retryable: false,
          previousAttempts: 1,
          maxAttempts: 3,
        })
      },
    ],
    [
      'ended with another machine',
      async () => {
        await repository.claimJobForWorker({ ...JOB, workerId: 'w-2' })
        await heldUntilClosed('w-2', true)
      },
    ],
    [
      'ended and was set aside',
      async () => {
        await heldUntilClosed('w-1', true)
        await studio.env.STUDIO_DB.prepare("UPDATE graphicsJobs SET resolvedAt = 'now'").run()
      },
    ],
  ])('does not get a job that %s', async (_what, since) => {
    await heldUntilClosed('w-1', true)
    await since()

    expect(await repository.giveClaimBack({ jobId: JOB.jobId, workerId: 'w-1' })).toBeNull()
    expect((await stateOf())?.status).toBe('failed')
  })
})
