import { describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
import { workerLogs } from '../../../server/db/graphicsSchema'
import { twoDigits, indices } from '../../../shared/kernel'
import type { WorkerLogEntry } from '../../../shared/types/worker'
import { makeStudioTestD1 } from './routes/test/registryTestDatabase'
import { ingestLogs, LOG_MESSAGE_MOST } from './workerLogStore'

const entry = (index: number): WorkerLogEntry => ({
  ts: `2026-01-01T00:00:${twoDigits(index % 60)}Z`,
  level: 'info',
  category: 'job',
  message: `line ${String(index)}`,
})

describe('ingestLogs', () => {
  it('stores a frame of more rows than one D1 statement binds', async () => {
    const database = createGraphicsDatabase(makeStudioTestD1())
    const entries = indices(60).map(entry)

    await ingestLogs(database, 'w-1', entries)

    const stored = await database.select().from(workerLogs).all()
    expect(stored.map((row) => row.message)).toEqual(entries.map((line) => line.message))
  })

  it('keeps no more of a message than its most', async () => {
    const database = createGraphicsDatabase(makeStudioTestD1())
    await ingestLogs(database, 'w-1', [{ ...entry(0), message: 'x'.repeat(1_000_000) }])
    const [stored] = await database.select().from(workerLogs).all()
    expect(stored?.message).toHaveLength(LOG_MESSAGE_MOST)
  })
})
