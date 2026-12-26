import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkers } from '../../../server/db/graphicsSchema'
import { CalendarDate } from '../../../shared/kernel'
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
      days: { [today()]: { image: 2, llm: 1 } },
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

    expect(await readContribution(ledger, 'w1', undefined)).toEqual({
      total: {},
      since: null,
      days: {},
    })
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
  const may2 = CalendarDate.fromEpochMs(Date.UTC(2026, 4, 2))

  it('sums kinds, takes the earliest day and lists each day', () => {
    expect(
      Contribution.of(
        [
          { kind: 'mesh', jobs: 0, day: '2026-01-01' },
          { kind: 'llm', jobs: 1, day: '2026-04-30' },
          { kind: 'image', jobs: 3, day: '2026-05-02' },
          { kind: 'llm', jobs: 4, day: '2026-05-02' },
        ],
        may2,
      ),
    ).toEqual({
      total: { image: 3, llm: 5 },
      since: '2026-04-30',
      days: { '2026-04-30': { llm: 1 }, '2026-05-02': { image: 3, llm: 4 } },
    })
  })

  it('lists the last 371 days and still counts what came before', () => {
    expect(
      Contribution.of(
        [
          { kind: 'image', jobs: 5, day: '2025-04-26' },
          { kind: 'image', jobs: 2, day: '2025-04-27' },
        ],
        may2,
      ),
    ).toEqual({ total: { image: 7 }, since: '2025-04-26', days: { '2025-04-27': { image: 2 } } })
  })
})
