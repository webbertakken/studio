// Rules: worker-pool.md ("A job's place in line"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { ANY_MODEL, type AskingOrder } from './candidateSelection'
import { createRepository, type WorkerConnectionsRepository } from './repository'
import { capabilities } from './test/testHarness'

const GAME = 'poker'
const PICTURE = 'picture-model'
const SONG = 'song-model'
const SOUND = 'sound-model'

let studio: StudioWorker
let repository: WorkerConnectionsRepository

const queue = (id: string, model: string, queuedAt: string) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind, queuedAt)
     VALUES (?, ?, 'queued', ?, 0, 'image', ?)`,
  )
    .bind(id, GAME, model, queuedAt)
    .run()

const offered = async (asking: Partial<AskingOrder> = {}) => {
  const order = { ...ANY_MODEL, ...asking }
  return (await repository.findQueuedJobForWorker(capabilities(), order, () => false))?.id ?? null
}

const claim = (jobId: string) =>
  repository.claimJobForWorker({ jobId, gameId: GAME, workerId: 'small-machine' })

beforeAll(async () => {
  studio = await startStudioWorker()
  repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
})

beforeEach(() => studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs').run())

afterAll(() => studio.dispose())

describe('the place in line of a job that comes back', () => {
  beforeEach(async () => {
    await queue('first', PICTURE, '2026-12-28T20:00:00.000Z')
    await queue('second', PICTURE, '2026-12-28T20:01:00.000Z')
    await claim('first')
  })

  it('is kept when a machine turned it down, however often', async () => {
    await repository.requeueJob({
      jobId: 'first',
      gameId: GAME,
      workerId: 'small-machine',
      place: 'kept',
    })
    await claim('first')
    await repository.requeueJob({
      jobId: 'first',
      gameId: GAME,
      workerId: 'small-machine',
      place: 'kept',
    })

    expect(await offered()).toBe('first')
  })

  it('is lost when its offer went unanswered', async () => {
    await repository.requeueJob({
      jobId: 'first',
      gameId: GAME,
      workerId: 'small-machine',
      place: 'last',
    })

    expect(await offered()).toBe('second')
  })

  it('is lost when its attempt failed', async () => {
    await repository.failJob({
      jobId: 'first',
      gameId: GAME,
      error: 'no space left on the disk',
      retryable: true,
      previousAttempts: 0,
      maxAttempts: 3,
    })

    expect(await offered()).toBe('second')
  })

  it('is lost when its machine went away with it', async () => {
    await repository.releaseClaim({
      jobId: 'first',
      gameId: GAME,
      workerId: 'small-machine',
      previousAttempts: 0,
      maxAttempts: 3,
      reason: 'worker went away',
      isLost: true,
    })

    expect(await offered()).toBe('second')
  })
})

describe('a machine short of memory for the model at the front of the line', () => {
  it('is offered a job of another model first', async () => {
    await queue('picture', PICTURE, '2026-12-28T20:00:00.000Z')
    await queue('sound', SOUND, '2026-12-28T20:01:00.000Z')

    expect(await offered({ last: [PICTURE] })).toBe('sound')
  })

  it('is offered that model again when nothing else waits', async () => {
    await queue('picture', PICTURE, '2026-12-28T20:00:00.000Z')

    expect(await offered({ last: [PICTURE] })).toBe('picture')
  })

  it('is asked in turn for the models it is short of, the one refused longest ago first', async () => {
    await queue('picture', PICTURE, '2026-12-28T20:00:00.000Z')
    await queue('song', SONG, '2026-12-28T20:01:00.000Z')

    expect(await offered({ last: [SONG, PICTURE] })).toBe('song')
    expect(await offered({ last: [PICTURE, SONG] })).toBe('picture')
  })
})

describe('a machine that stays with the model it just used', () => {
  beforeEach(async () => {
    await queue('picture', PICTURE, '2026-12-28T20:00:00.000Z')
    await queue('sound', SOUND, '2026-12-28T20:01:00.000Z')
  })

  it('is offered a job of that model before one that waited longer', async () => {
    expect(await offered({ first: SOUND })).toBe('sound')
  })

  it('is offered the one of them that waited longest', async () => {
    await queue('later-sound', SOUND, '2026-12-28T20:03:00.000Z')
    await queue('earlier-sound', SOUND, '2026-12-28T19:00:00.000Z')

    expect(await offered({ first: SOUND })).toBe('earlier-sound')
  })

  it('is offered the job that waited longest when none of that model waits', async () => {
    expect(await offered({ first: SONG })).toBe('picture')
  })

  it('is offered the others first while it is short of memory for that model', async () => {
    expect(await offered({ first: SOUND, last: [SOUND] })).toBe('picture')
  })
})
