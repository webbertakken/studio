// Rules: worker-pool.md ("Dispatch"), against a real D1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'
import { ANY_MODEL } from './candidateSelection'
import { createRepository, type WorkerConnectionsRepository } from './repository'
import { capabilities } from './test/testHarness'

const NOW = Date.parse('2026-12-30T04:00:00.000Z')
const HERE = { workerId: 'w-1', now: NOW }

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
  (await repository.findQueuedJobForWorker(capabilities(), { ...ANY_MODEL, notNow }, () => false))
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

/** So many jobs, an hour older than whatever a test queues behind them. */
const queueMany = (
  count: number,
  job: { kind: string; engine: string; task?: string; failedOn?: string },
) =>
  studio.env.STUDIO_DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
     INSERT INTO graphicsJobs (id, gameId, status, model, attempts, kind, queuedAt, modelSource, task, failedOn)
     SELECT 'old-' || i, 'harbour', 'queued', 'any', 0, ?2, '2026-12-25T00:00:00.000Z', ?3, ?4, ?5 FROM n`,
  )
    .bind(count, job.kind, sourceOf(job.engine), job.task ?? '{}', job.failedOn ?? null)
    .run()

const sourceOf = (engine: string) =>
  JSON.stringify({
    engine,
    files: [],
    cliDefaults: { cfgScale: 0, steps: 0, width: 0, height: 0 },
  })

const machine = capabilities({ taskKinds: ['image', 'sound'], modelEngines: ['sd-cpp', 'sa3-cpp'] })

describe('a queue led by jobs a machine can do nothing with', () => {
  const BEHIND = '2026-12-25T01:00:00.000Z'

  it.each([
    ['of an engine it does not run', { kind: 'image', engine: 'torch' }],
    [
      'with an input it does not read',
      { kind: 'sound', engine: 'sa3-cpp', task: '{"initAudioUrl":"https://studio.test/a.wav"}' },
    ],
  ])('gives it the job behind sixty %s', async (_, job) => {
    await queueMany(60, job)
    await queue('behind', 'any', BEHIND)

    const found = await repository.findQueuedJobForWorker(machine, ANY_MODEL, () => false, HERE)

    expect(found?.id).toBe('behind')
  })

  it('gives it the job behind sixty that failed on it a moment ago, and that another may do', async () => {
    await queueMany(60, {
      kind: 'image',
      engine: 'sd-cpp',
      failedOn: JSON.stringify({ 'w-1': NOW - 60_000 }),
    })
    await queue('behind', 'any', BEHIND)
    const failedHere = (job: { failedOn: string | null }) => job.failedOn !== null

    const found = await repository.findQueuedJobForWorker(machine, ANY_MODEL, failedHere, HERE)

    expect(found?.id).toBe('behind')
  })

  it('still offers what it cannot tell: no source, one that does not read, and an engine nobody knows', async () => {
    for (const source of [null, 'no JSON', sourceOf('engine-of-tomorrow')]) {
      await studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs').run()
      await queue('one', 'any', BEHIND)
      await studio.env.STUDIO_DB.prepare('UPDATE graphicsJobs SET modelSource = ?, task = ?')
        .bind(source, 'no JSON')
        .run()

      const found = await repository.findQueuedJobForWorker(machine, ANY_MODEL, () => false, HERE)

      expect(found?.id).toBe('one')
    }
  })

  it('reads the jobs that are queued and no other, twice when the first fifty were all left to others', async () => {
    await studio.env.STUDIO_DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
       INSERT INTO graphicsJobs (id, gameId, status, kind) SELECT 'done-' || i, 'harbour', 'done', 'image' FROM n`,
    ).run()
    await queueMany(200, { kind: 'image', engine: 'torch' })
    await queue('behind', 'any', BEHIND)
    const { cost, db } = countedDatabase(studio.env.STUDIO_DB)
    const counted = createRepository(createGraphicsDatabase(db))

    await counted.findQueuedJobForWorker(machine, ANY_MODEL, () => false, HERE)
    expect(cost.rows).toBeLessThan(450)

    await studio.env.STUDIO_DB.prepare(
      "UPDATE graphicsJobs SET modelSource = NULL WHERE status = 'queued'",
    ).run()
    cost.rows = 0
    await counted.findQueuedJobForWorker(machine, ANY_MODEL, () => true, HERE)
    expect(cost.rows).toBeLessThan(900)
  })
})
