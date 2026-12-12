// Rules: architecture.md (Environment, Admission); public-api.md (Shape).
import { afterEach, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../test/telemetrySink'
import { type StudioWorker, startStudioWorker } from '../test/worker/studioWorker'

let worker: StudioWorker | undefined

afterEach(async () => {
  await worker?.dispose()
  worker = undefined
})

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
