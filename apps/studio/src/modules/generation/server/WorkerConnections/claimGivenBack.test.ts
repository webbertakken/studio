// Rules: worker-pool.md ("A job in flight across a reconnect", "Stage progress"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { createRepository, type WorkerConnectionsRepository } from './repository'

const JOB = 'mesh-1'
const GAME = 'runs'

let studio: StudioWorker
let repository: WorkerConnectionsRepository

type Row = Record<string, string | number | null>

const rowOf = async (): Promise<Row | null> =>
  studio.env.STUDIO_DB.prepare('SELECT * FROM graphicsJobs WHERE id = ?').bind(JOB).first<Row>()

const queued = async () => {
  await studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind) VALUES (?, ?, 'queued', 'trellis2', 0, 'mesh')`,
  )
    .bind(JOB, GAME)
    .run()
}

const claimedBy = async (workerId: string) => {
  expect(await repository.claimJobForWorker({ jobId: JOB, gameId: GAME, workerId })).toBe(true)
}

const droppedBy = async (workerId: string, previousAttempts = 0) => {
  await repository.releaseClaim({
    jobId: JOB,
    gameId: GAME,
    workerId,
    previousAttempts,
    maxAttempts: 3,
    reason: 'worker disconnected',
    isLost: false,
  })
}

const stageNamed = (stage: string, step: number, at: string) =>
  repository.recordJobProgress({
    jobId: JOB,
    gameId: GAME,
    workerId: 'w-1',
    progressJson: JSON.stringify({ stage, step, steps: 3, at }),
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
})

beforeEach(async () => {
  await studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs').run()
  await queued()
  await claimedBy('w-1')
})

afterAll(async () => {
  await studio.dispose()
})

describe('giving a claim back', () => {
  it('answers a claim the row still holds, and writes nothing', async () => {
    const before = await rowOf()

    const held = await repository.giveClaimBack({ jobId: JOB, workerId: 'w-1' })

    expect(held).toEqual({ jobId: JOB, gameId: GAME, attempts: 0, model: 'trellis2' })
    expect(await rowOf()).toEqual(before)
  })

  it('claims a job its drop released again, its attempt uncounted and its stage kept', async () => {
    await stageNamed('refine', 2, '2026-12-22T05:53:01.000Z')
    await droppedBy('w-1', 1)
    expect(await rowOf()).toMatchObject({ status: 'queued', attempts: 2, claimedBy: null })

    const held = await repository.giveClaimBack({ jobId: JOB, workerId: 'w-1' })

    expect(held).toEqual({ jobId: JOB, gameId: GAME, attempts: 1, model: 'trellis2' })
    const row = await rowOf()
    expect(row).toMatchObject({
      status: 'claimed',
      claimedBy: 'w-1',
      attempts: 1,
      lastError: null,
      progressJson: JSON.stringify({
        stage: 'refine',
        step: 2,
        steps: 3,
        at: '2026-12-22T05:53:01.000Z',
      }),
    })
    expect(row?.['claimedAt']).not.toBeNull()
    expect(row?.['startedAt']).not.toBeNull()
  })

  it.each<[string, () => Promise<unknown>]>([
    [
      'another worker claimed since',
      async () => {
        await droppedBy('w-1')
        await claimedBy('w-2')
      },
    ],
    [
      'another worker claimed and dropped since',
      async () => {
        await droppedBy('w-1')
        await claimedBy('w-2')
        await droppedBy('w-2', 1)
      },
    ],
    [
      'that failed',
      () =>
        repository.failJob({
          jobId: JOB,
          gameId: GAME,
          error: 'boom',
          retryable: false,
          previousAttempts: 0,
          maxAttempts: 3,
        }),
    ],
    [
      'that is done',
      () =>
        repository.markJobDoneJson({
          workerId: 'w-1',
          jobId: JOB,
          gameId: GAME,
          resultJson: '{}',
          prompt: null,
        }),
    ],
    [
      'queued anew, its attempts at 0',
      async () => {
        await droppedBy('w-1')
        await studio.env.STUDIO_DB.prepare('UPDATE graphicsJobs SET attempts = 0').run()
      },
    ],
  ])('does not give back a job %s', async (_case, since) => {
    await since()
    const before = await rowOf()

    expect(await repository.giveClaimBack({ jobId: JOB, workerId: 'w-1' })).toBeNull()
    expect(await rowOf()).toEqual(before)
  })

  it('does not know a job that is gone', async () => {
    expect(await repository.giveClaimBack({ jobId: 'never', workerId: 'w-1' })).toBeNull()
  })
})

describe('a stage named again', () => {
  it('keeps the time it was first named, and a next stage takes its own', async () => {
    await stageNamed('refine', 2, '2026-12-22T05:53:01.000Z')
    await stageNamed('refine', 2, '2026-12-22T05:54:22.000Z')
    expect(JSON.parse(String((await rowOf())?.['progressJson']))).toMatchObject({
      stage: 'refine',
      at: '2026-12-22T05:53:01.000Z',
    })

    await stageNamed('texture', 3, '2026-12-22T05:56:15.000Z')
    expect(JSON.parse(String((await rowOf())?.['progressJson']))).toMatchObject({
      stage: 'texture',
      at: '2026-12-22T05:56:15.000Z',
    })
  })
})
