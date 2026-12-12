import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
/**
 * D1-availability behaviour for the worker-token / registration-secret
 * middlewares. A transient D1 outage on this auth path must surface as a
 * retryable 503 (not a 500 crash), and only reach Sentry once retries are
 * exhausted. Permanent errors stay loud (500).
 */
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../shared/kernel/testing'
import type { WorkerApp } from './types'
import { deriveWorkerAuthToken, requireRegistrationSecret, requireWorkerToken } from './workerAuth'

/** Fake D1 whose `.all()` throws `error` (drizzle `.get()` runs `.all()`). */
function failingDatabase(error: Error): D1Database {
  const statement = {
    bind: () => statement,
    all: async () => {
      throw error
    },
    first: async () => {
      throw error
    },
    run: async () => {
      throw error
    },
    raw: async () => {
      throw error
    },
  }
  return {
    prepare: () => statement,
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database
}

function appWith(database: D1Database, middleware: 'worker' | 'registration') {
  const app = new Hono<WorkerApp>().use('*', async (c, next) => {
    c.set('database', createGraphicsDatabase(database))
    await next()
  })
  if (middleware === 'worker') {
    app.get('/workers/:id/connect', requireWorkerToken, (c) => c.json({ ok: true }))
  } else {
    app.get('/workers/register-requests/:id', requireRegistrationSecret, (c) =>
      c.json({ ok: true }),
    )
  }
  return app
}

describe('requireWorkerToken — D1 availability', () => {
  let sink: TelemetrySinkHandle

  beforeEach(() => {
    sink = installTelemetrySink()
  })
  afterEach(() => {
    sink.uninstall()
  })

  it('returns 503 when the worker lookup keeps failing transiently', async () => {
    const app = appWith(
      failingDatabase(new Error('D1_ERROR: internal error; reference = workerdown')),
      'worker',
    )
    const response = await app.request('/workers/w-1/connect', {
      headers: { Authorization: 'Bearer secret' },
    })
    expect(response.status).toBe(503)
    // A retryable answer, so the worker knows to come back — and Logs, not an
    // Issue: a D1 blip is not a studio bug (STUDIO-WORKER-A / -1).
    expect(response.headers.get('Retry-After')).toBe('5')
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'workerAuth',
      message: 'Worker lookup failed after retries — answering 503',
    })
    expect(sink.entries.filter((entry) => entry.channel === 'incident')).toEqual([])
  })

  it('rethrows a permanent DB error as a 500 rather than masking it', async () => {
    const app = appWith(
      failingDatabase(new Error('no such table: studioWorkers: SQLITE_ERROR')),
      'worker',
    )
    const response = await app.request('/workers/w-1/connect', {
      headers: { Authorization: 'Bearer secret' },
    })
    expect(response.status).toBe(500)
  })
})

describe('requireRegistrationSecret — D1 availability', () => {
  let sink: TelemetrySinkHandle

  beforeEach(() => {
    sink = installTelemetrySink()
  })
  afterEach(() => {
    sink.uninstall()
  })

  it('returns 503 when the registration lookup keeps failing transiently', async () => {
    const app = appWith(failingDatabase(new Error('Network connection lost.')), 'registration')
    const response = await app.request('/workers/register-requests/r-1', {
      headers: { Authorization: 'Bearer secret' },
    })
    expect(response.status).toBe(503)
    expect(response.headers.get('Retry-After')).toBe('5')
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'workerAuth',
      message: 'Registration lookup failed after retries — answering 503',
    })
    expect(sink.entries.filter((entry) => entry.channel === 'incident')).toEqual([])
  })
})

describe('deriveWorkerAuthToken', () => {
  it('derives the same 32-byte hex token for the same secret and worker', async () => {
    const first = await deriveWorkerAuthToken('secret', 'worker-1')
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(await deriveWorkerAuthToken('secret', 'worker-1')).toBe(first)
  })

  it('derives distinct tokens for another secret or another worker', async () => {
    const token = await deriveWorkerAuthToken('secret', 'worker-1')
    expect(await deriveWorkerAuthToken('other-secret', 'worker-1')).not.toBe(token)
    expect(await deriveWorkerAuthToken('secret', 'worker-2')).not.toBe(token)
  })
})
