// Rules: architecture.md (The size of the database); worker-pool.md (Joining the pool).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../test/telemetrySink'
import { type StudioWorker, startStudioWorker } from '../test/worker/studioWorker'
import { runUpkeep } from './upkeep'

const NOW = new Date('2026-12-20T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const ago = (ms: number) => NOW.getTime() - ms

let studio: StudioWorker
const run = (query: string, ...values: unknown[]) =>
  studio.env.STUDIO_DB.prepare(query)
    .bind(...values)
    .run()
const idsIn = async (table: string) =>
  (
    await studio.env.STUDIO_DB.prepare(`SELECT id FROM ${table} ORDER BY id`).all<{ id: string }>()
  ).results.map((row) => row.id)

beforeAll(async () => {
  studio = await startStudioWorker()
})
afterAll(() => studio.dispose())

describe('the upkeep', () => {
  it('clears sign-ins past their time, whatever their size, and leaves the others', async () => {
    const begin = (id: string, value: string, expiresAt: number) =>
      run(
        'INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, 0, 0)',
        id,
        id,
        value,
        expiresAt,
      )
    await begin('large-and-old', 'x'.repeat(500_000), ago(1))
    await begin('open', 'x', ago(-HOUR))
    const mail = (id: string, askedAt: number) =>
      run(
        'INSERT INTO signInLinkMail (id, email, askedAt) VALUES (?, ?, ?)',
        id,
        'a@b.test',
        askedAt,
      )
    await mail('yesterday', ago(DAY + 1))
    await mail('today', ago(HOUR))
    await runUpkeep(studio.env.STUDIO_DB, NOW)
    expect(await idsIn('verification')).toEqual(['open'])
    expect(await idsIn('signInLinkMail')).toEqual(['today'])
  })

  it('clears old requests to join that were never let in', async () => {
    const ask = (id: string, status: string, requestedAt: number) =>
      run(
        `INSERT INTO workerRegistrationRequests
           (id, installId, registrationSecretHash, machineName, username, agentVersion, engine, status, requestedAt)
         VALUES (?, ?, 'h', 'm', 'u', '1', 'e', ?, ?)`,
        id,
        id,
        status,
        new Date(requestedAt).toISOString(),
      )
    await ask('approved-long-ago', 'approved', ago(200 * DAY))
    await ask('rejected-last-week', 'rejected', ago(8 * DAY))
    await ask('rejected-long-ago', 'rejected', ago(31 * DAY))
    await ask('waits-since-today', 'pending', ago(HOUR))
    await ask('waits-too-long', 'pending', ago(8 * DAY))
    await runUpkeep(studio.env.STUDIO_DB, NOW)
    expect(await idsIn('workerRegistrationRequests')).toEqual([
      'approved-long-ago',
      'rejected-last-week',
      'waits-since-today',
    ])
  })

  it('goes on past a part that fails, and says which', async () => {
    const sink = installTelemetrySink()
    await run('ALTER TABLE verification RENAME TO verificationAway')
    await run('DELETE FROM databaseSize')
    await runUpkeep(studio.env.STUDIO_DB, NOW)
    await run('ALTER TABLE verificationAway RENAME TO verification')
    sink.expectTelemetry({
      channel: 'degraded',
      message: 'a part of the upkeep failed; the next run tries again',
      fieldsContaining: { part: 'sign-ins' },
    })
    sink.uninstall()
    const days = await studio.env.STUDIO_DB.prepare('SELECT COUNT(*) AS n FROM databaseSize').first(
      'n',
    )
    expect(days).toBe(1)
  })
})
