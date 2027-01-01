// Rules: architecture.md (Environment, Admission); public-api.md (Shape).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTelemetrySink } from '../test/telemetrySink'
import { refusingD1 } from '../test/worker/refusingD1'
import {
  OWNER_EMAIL,
  startMemoryStudio,
  type StudioWorker,
  startStudioWorker,
} from '../test/worker/studioWorker'

let worker: StudioWorker | undefined

afterEach(async () => {
  await worker?.dispose()
  worker = undefined
})

/** What the studio answers, its waits passing on the clock of the test. */
const answerOf = async (path: string, init: { cookie?: string } = {}): Promise<Response> => {
  if (!worker) throw new Error('no studio runs')
  const answers: Response[] = []
  void worker.request(path, init).then((answer) => answers.push(answer))
  while (answers.length === 0) {
    await vi.advanceTimersByTimeAsync(100)
    await new Promise((resolve) => setImmediate(resolve))
  }
  const [answer] = answers
  if (!answer) throw new Error('no answer came')
  return answer
}

describe('the studio worker', () => {
  it('answers an unknown API route with 404 not_found', async () => {
    worker = await startStudioWorker()
    const response = await worker.request('/api/v1/nothing-here')
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'No such route', code: 'not_found' })
  })

  it('answers 503 not_configured with Retry-After without an auth secret outside development', async () => {
    const telemetry = installTelemetrySink()
    worker = await startStudioWorker({ MODE: 'production', BETTER_AUTH_SECRET: undefined })
    const response = await worker.request('/api/v1/me')
    telemetry.uninstall()
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await response.json()).toMatchObject({ code: 'not_configured' })
  })

  it('refuses every first sign-in, with an incident, when no owner e-mail is configured', async () => {
    const telemetry = installTelemetrySink()
    worker = await startStudioWorker({ STUDIO_OWNER_EMAIL: undefined })
    await expect(worker.signIn('owner@studio.test')).rejects.toThrow(/403/)
    telemetry.uninstall()
    expect(telemetry.entries).toContainEqual(
      expect.objectContaining({ channel: 'incident', scope: 'admission' }),
    )
  })

  it('keeps the realtime socket for members', async () => {
    worker = await startStudioWorker()
    const response = await worker.request('/api/v1/generation/realtime', {
      headers: { upgrade: 'websocket' },
    })
    expect(response.status).toBe(401)
  })
})

describe('the studio on a database that refuses every query', () => {
  let refusedUntil = 0
  let cookie = ''

  beforeEach(async () => {
    worker = await startMemoryStudio()
    cookie = await worker.signIn(OWNER_EMAIL)
    refusedUntil = 0
    Object.assign(worker.env, {
      STUDIO_DB: refusingD1(worker.env.STUDIO_DB, () => Date.now() < refusedUntil),
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('answers a member once the database does', async () => {
    refusedUntil = Date.now() + 5_700

    const response = await answerOf('/api/v1/me', { cookie })

    expect(response.status).toBe(200)
    expect(Date.now()).toBeGreaterThanOrEqual(refusedUntil)
  })

  it('answers 503 unavailable with Retry-After when the database goes on refusing', async () => {
    const telemetry = installTelemetrySink()
    refusedUntil = Infinity

    const response = await answerOf('/api/v1/me', { cookie })
    telemetry.uninstall()

    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await response.json()).toMatchObject({ code: 'unavailable' })
    telemetry.expectTelemetry({
      channel: 'incident',
      scope: 'd1',
      fieldsContaining: { path: '/api/v1/me' },
    })
  })
})

describe('the studio on a file store that refuses every file', () => {
  const PICTURE = '/api/v1/generation/assets/goe/creatures/golem/latest.webp'

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    'get: We encountered an internal error. Please try again. (10001)',
    'get: Reduce your concurrent request rate for the same object. (10058)',
  ])('answers 503 unavailable with Retry-After and blames the file store: %s', async (refusal) => {
    const telemetry = installTelemetrySink()
    worker = await startMemoryStudio()
    const get = vi.spyOn(worker.env.STUDIO_ASSETS, 'get').mockRejectedValue(new Error(refusal))
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })

    const response = await answerOf(PICTURE)
    telemetry.uninstall()

    expect(get).toHaveBeenCalledTimes(5)
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await response.json()).toMatchObject({ code: 'unavailable' })
    telemetry.expectTelemetry({
      channel: 'incident',
      scope: 'r2',
      fieldsContaining: { method: 'GET', path: PICTURE },
    })
  })
})
