import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { LogEntry } from '../../../../shared/logging'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import type { GraphicsApp } from '../types'
import { CLIENT_LOG_MAX_BODY_BYTES, clientLogRoutes } from './clientLog'

let sink: TelemetrySinkHandle

beforeEach(() => {
  sink = installTelemetrySink()
})

afterEach(() => sink.uninstall())

function makeApp() {
  return new Hono<GraphicsApp>()
    .use('*', async (c, next) => {
      c.set('uid', aPlayerUid('caller-uid'))
      c.set('role', 'owner')
      await next()
    })
    .route('/', clientLogRoutes)
}

const entry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  timestamp: '2026-01-01T00:00:00.000Z',
  level: 'error',
  category: 'generation',
  method: 'POST',
  path: '/jobs/promote',
  status: 403,
  durationMs: 20,
  error: 'No creator role on this game',
  ...overrides,
})

const post = (app: ReturnType<typeof makeApp>, body: unknown, env: object = {}) =>
  app.request(
    '/client-log',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    env,
  )

describe('POST /client-log', () => {
  it('reports browser errors as degraded and steps as trace, sanitised', async () => {
    const response = await post(makeApp(), {
      entries: [
        entry({ error: 'denied for ada@example.com' }),
        entry({ level: 'info', path: '/jobs?game=x', status: 200, error: undefined }),
      ],
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, accepted: 2 })
    const degraded = sink.expectTelemetry({ channel: 'degraded', scope: 'client' })
    expect(degraded.fields).toMatchObject({ uid: aPlayerUid('caller-uid'), path: '/jobs/promote' })
    expect(degraded.error).toBe('denied for [email]')
    const trace = sink.expectTelemetry({ channel: 'trace', scope: 'client' })
    expect(trace.fields).toMatchObject({ path: '/jobs', status: 200 })
  })

  it('answers 400 for a malformed batch', async () => {
    const response = await post(makeApp(), { entries: [{ level: 'fatal' }] })
    expect(response.status).toBe(400)
    expect(sink.entries.filter((logged) => logged.scope === 'client')).toEqual([])
  })

  it('answers 413 for a body over the size cap', async () => {
    const app = makeApp()
    const response = await app.request('/client-log', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(CLIENT_LOG_MAX_BODY_BYTES + 1),
      },
      body: JSON.stringify({ entries: [entry()] }),
    })
    expect(response.status).toBe(413)
  })

  it('answers 413 for a body that streams past the cap without declaring its length', async () => {
    const oversized = JSON.stringify({
      entries: [entry()],
      padding: 'x'.repeat(CLIENT_LOG_MAX_BODY_BYTES),
    })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(oversized))
        controller.close()
      },
    })
    const response = await makeApp().request('/client-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit)
    expect(response.status).toBe(413)
  })

  it('answers 429 once the caller exceeds the rate limit, keyed by uid', async () => {
    const limit = vi.fn(async () => ({ success: false }))
    const response = await post(
      makeApp(),
      { entries: [entry()] },
      { CLIENT_LOG_RATE_LIMIT: { limit } },
    )

    expect(response.status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'caller-uid' })
    expect(sink.entries.filter((logged) => logged.scope === 'client')).toEqual([])
  })
})
