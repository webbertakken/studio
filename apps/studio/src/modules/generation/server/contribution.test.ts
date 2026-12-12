import { CalendarDate } from '../../../shared/kernel'
import { and, eq } from 'drizzle-orm'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkers } from '../../../server/db/graphicsSchema'
import { Contribution, countCompletion, readContribution, tagContributions } from './contribution'
import { makeStudioTestDatabase } from './routes/test/registryTestDatabase'

const MACHINE = '0123456789abcdef0123456789abcdef'

function database(): GraphicsDatabase {
  return makeStudioTestDatabase() as GraphicsDatabase
}

async function addWorker(ledger: GraphicsDatabase, id: string, machineId: string | null) {
  await ledger
    .insert(studioWorkers)
    .values({
      id,
      machineName: `pc-${id}`,
      username: 'u',
      agentVersion: '0.4.40',
      authTokenHash: 'h',
      machineId,
    })
    .run()
}

async function addJob(ledger: GraphicsDatabase, id: string, kind: string, status = 'claimed') {
  await ledger.insert(graphicsJobs).values({ id, gameId: 'g', kind, status }).run()
}

/** Complete a job the way both completion paths do: count, then mark done, in one batch. */
async function complete(ledger: GraphicsDatabase, workerId: string, jobId: string) {
  await ledger.batch([
    countCompletion(ledger, { workerId, jobId, gameId: 'g' }),
    ledger
      .update(graphicsJobs)
      .set({ status: 'done' })
      .where(and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.gameId, 'g'))),
  ])
}

const today = () => CalendarDate.fromEpochMs(Date.now())

describe('contribution ledger (worker-pool.md#contribution)', () => {
  it('counts a completion per worker and kind', async () => {
    const ledger = database()
    await addWorker(ledger, 'w1', null)
    await addJob(ledger, 'j1', 'image')
    await addJob(ledger, 'j2', 'image')
    await addJob(ledger, 'j3', 'llm')
    for (const job of ['j1', 'j2', 'j3']) await complete(ledger, 'w1', job)

    expect(await readContribution(ledger, 'w1', undefined)).toEqual({
      total: { image: 2, llm: 1 },
      since: today(),
    })
  })

  it('never counts a repeated completion of a done job', async () => {
    const ledger = database()
    await addWorker(ledger, 'w1', null)
    await addJob(ledger, 'j1', 'image')
    await complete(ledger, 'w1', 'j1')
    await complete(ledger, 'w1', 'j1')

    expect((await readContribution(ledger, 'w1', undefined)).total).toEqual({ image: 1 })
  })

  it('counts nothing for a job that does not exist', async () => {
    const ledger = database()
    await addWorker(ledger, 'w1', null)
    await complete(ledger, 'w1', 'missing')

    expect(await readContribution(ledger, 'w1', undefined)).toEqual({ total: {}, since: null })
  })

  it('keeps a machine together across reinstalls', async () => {
    const ledger = database()
    await addWorker(ledger, 'old', null)
    await addJob(ledger, 'j1', 'image')
    await complete(ledger, 'old', 'j1')
    // The old install updates and says which machine it runs on.
    expect(await tagContributions(ledger, 'old', MACHINE)).toBe(1)
    expect(await tagContributions(ledger, 'old', MACHINE)).toBe(0)
    // A reinstall: a new worker id on the same machine.
    await addWorker(ledger, 'new', MACHINE)
    await addJob(ledger, 'j2', 'audio_stt')
    await complete(ledger, 'new', 'j2')

    expect((await readContribution(ledger, 'new', MACHINE)).total).toEqual({
      image: 1,
      audio_stt: 1,
    })
    expect((await readContribution(ledger, 'new', undefined)).total).toEqual({ audio_stt: 1 })
  })

  it('outlives the jobs it counted', async () => {
    const ledger = database()
    await addWorker(ledger, 'w1', MACHINE)
    await addJob(ledger, 'j1', 'video')
    await complete(ledger, 'w1', 'j1')
    await ledger.delete(graphicsJobs).run()

    expect((await readContribution(ledger, 'w1', MACHINE)).total).toEqual({ video: 1 })
  })
})

describe('Contribution.of', () => {
  it('sums kinds and takes the earliest day', () => {
    expect(
      Contribution.of([
        { kind: 'image', jobs: 3, since: '2026-05-02' },
        { kind: 'llm', jobs: 1, since: '2026-04-30' },
        { kind: 'mesh', jobs: 0, since: '2026-01-01' },
      ]),
    ).toEqual({ total: { image: 3, llm: 1 }, since: '2026-04-30' })
  })
})

describe('migration 0084 backfill', () => {
  it('counts the done jobs the studio still holds, by worker, kind and day', () => {
    const sqlite = new DatabaseSync(':memory:')
    const directory = fileURLToPath(new URL('../../../../migrations/graphics', import.meta.url))
    const files = readdirSync(directory)
      .filter((file) => file.endsWith('.sql'))
      .toSorted()
    const migrate = (file: string) => sqlite.exec(readFileSync(`${directory}/${file}`, 'utf8'))
    for (const file of files.filter((name) => name < '0084')) migrate(file)
    const insert = sqlite.prepare(
      'INSERT INTO graphicsJobs (id, gameId, kind, status, lastWorkerId, completedAt) VALUES (?, ?, ?, ?, ?, ?)',
    )
    insert.run('a', 'g', 'image', 'done', 'w1', '2026-05-01T10:00:00.000Z')
    insert.run('b', 'g', 'image', 'done', 'w1', '2026-05-01T23:59:00.000Z')
    insert.run('c', 'g', 'llm', 'done', 'w1', '2026-05-02T08:00:00.000Z')
    insert.run('d', 'g', 'image', 'failed', 'w1', '2026-05-02T08:00:00.000Z')
    insert.run('e', 'g', 'image', 'done', null, '2026-05-02T08:00:00.000Z')
    migrate('0085_worker_contribution.sql')

    expect(
      sqlite
        .prepare(
          'SELECT workerId, kind, day, jobs FROM studioWorkerContributions ORDER BY day, kind',
        )
        .all(),
    ).toEqual([
      { workerId: 'w1', kind: 'image', day: '2026-05-01', jobs: 2 },
      { workerId: 'w1', kind: 'llm', day: '2026-05-02', jobs: 1 },
    ])
  })
})
