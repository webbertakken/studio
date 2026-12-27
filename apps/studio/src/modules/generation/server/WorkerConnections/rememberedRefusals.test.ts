import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../../../test/telemetrySink'
import { RememberedRefusals } from './rememberedRefusals'
import { type CurrentJob, SessionStore } from './sessionStore'
import { capabilities, makeFakeWs } from './test/testHarness'

const SONG = 'ace-music-v1-flash'
const NOW = 1_000_000

const storeHolding = (currentJob: CurrentJob) => {
  const store = new SessionStore()
  store.upsert({
    workerId: 'w-1',
    ws: makeFakeWs().ws,
    capabilities: capabilities(),
    currentJob,
    connectedAt: 1,
    lastHeartbeatAt: 1,
    authenticated: true,
    paused: false,
  })
  return store
}

const song: CurrentJob = { jobId: 'song-1', gameId: 'g', attempts: 0, model: SONG }

let sink: ReturnType<typeof installTelemetrySink>
beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('RememberedRefusals (worker-pool.md, "Outcomes")', () => {
  it.each([
    ['insufficient_memory', { memoryShortages: { [SONG]: { since: NOW, refusedAt: NOW } } }],
    ['model_switched_off', { refusedModels: { [SONG]: NOW } }],
  ] as const)('keeps the model of a job refused with %s', (code, kept) => {
    const store = storeHolding(song)

    RememberedRefusals.refused(store, { workerId: 'w-1', jobId: 'song-1', code }, NOW)

    expect(store.get('w-1')).toMatchObject(kept)
  })

  it.each(['busy', 'paused', undefined] as const)('keeps nothing of a refusal with %s', (code) => {
    const store = storeHolding(song)
    const before = store.get('w-1')

    RememberedRefusals.refused(store, { workerId: 'w-1', jobId: 'song-1', code }, NOW)

    expect(store.get('w-1')).toBe(before)
  })

  it('says so when the held job names no model', () => {
    const store = storeHolding({ jobId: 'song-1', gameId: 'g', attempts: 0 })
    const refusal = { workerId: 'w-1', jobId: 'song-1', code: 'insufficient_memory' } as const

    RememberedRefusals.refused(store, refusal, NOW)

    expect(store.get('w-1')?.memoryShortages).toBeUndefined()
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'workerConnections',
      message: 'a refused model could not be remembered',
      fieldsContaining: refusal,
    })
  })

  it('leaves a session without shortages as it is when its worker takes a job', () => {
    const store = storeHolding(song)
    const before = store.get('w-1')

    RememberedRefusals.accepted(store, 'w-1')

    expect(store.get('w-1')).toBe(before)
  })
})
