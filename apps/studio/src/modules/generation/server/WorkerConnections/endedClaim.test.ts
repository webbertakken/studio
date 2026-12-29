// Rules: worker-pool.md ("A claim that is over"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { createRepository, type WorkerConnectionsRepository } from './repository'

const JOB = { jobId: 'picture-1', gameId: 'poker' }
const TRIES = { previousAttempts: 0, maxAttempts: 3 }

let studio: StudioWorker
let repository: WorkerConnectionsRepository

const run = (sql: string, ...values: unknown[]) =>
  studio.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const job = () =>
  studio.env.STUDIO_DB.prepare(
    'SELECT status, claimedBy, attempts, lastError FROM graphicsJobs',
  ).first()

/** The ways `workerId` gives a job up while the studio thinks that it holds it. */
const WAYS_BACK: [string, (workerId: string) => Promise<unknown>][] = [
  [
    'its socket closes',
    (workerId) =>
      repository.releaseClaim({
        ...JOB,
        ...TRIES,
        workerId,
        reason: 'worker disconnected',
        isLost: false,
      }),
  ],
  [
    'its socket drops without a word',
    (workerId) =>
      repository.releaseClaim({
        ...JOB,
        ...TRIES,
        workerId,
        reason: 'worker disconnected',
        isLost: true,
      }),
  ],
  [
    'it says that it is idle',
    (workerId) => repository.requeueJob({ ...JOB, workerId, place: 'last' }),
  ],
  [
    'it says that the job failed',
    (workerId) =>
      repository.failJob({
        ...JOB,
        ...TRIES,
        workerId,
        error: 'no answer to the upload',
        retryable: true,
      }),
  ],
]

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
  await repository.claimJobForWorker({ ...JOB, workerId: 'w-1' })
})

afterAll(() => studio.dispose())

describe.each(WAYS_BACK)('a worker that gives its job up as %s', (_, giveUp) => {
  it('puts it back in line', async () => {
    await giveUp('w-1')

    expect(await job()).toMatchObject({ status: 'queued', claimedBy: null })
  })

  it('leaves it finished when its result is stored already', async () => {
    await run(`UPDATE graphicsJobs SET status = 'done', completedAt = 'now'`)

    await giveUp('w-1')

    expect(await job()).toEqual({
      status: 'done',
      claimedBy: 'w-1',
      attempts: 0,
      lastError: null,
    })
  })

  it('leaves it to the worker that makes it by now', async () => {
    await run(`UPDATE graphicsJobs SET claimedBy = 'w-2'`)

    await giveUp('w-1')

    expect(await job()).toMatchObject({ status: 'claimed', claimedBy: 'w-2', attempts: 0 })
  })
})
