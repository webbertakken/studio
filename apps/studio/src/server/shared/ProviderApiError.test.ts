import { installTelemetrySink, type TelemetrySinkHandle } from '../../shared/kernel/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ProviderApiError,
  classifyHttpStatusAsTransient,
  logProviderFailure,
} from './ProviderApiError'

describe('ProviderApiError', () => {
  it('extends Error so generic catch handlers keep working', () => {
    const error = new ProviderApiError('Upstream blew up', {
      provider: 'elevenlabs',
      isTransient: true,
      kind: 'http',
      httpStatus: 503,
    })

    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(ProviderApiError)
    expect(error.message).toBe('Upstream blew up')
  })

  it('carries a stable name so log scrubbers can match it', () => {
    const error = new ProviderApiError('boom', {
      provider: 'suno',
      isTransient: false,
      kind: 'http',
      httpStatus: 401,
    })

    expect(error.name).toBe('ProviderApiError')
  })

  it('exposes the classification fields callers branch on', () => {
    const transient = new ProviderApiError('Service Unavailable', {
      provider: 'elevenlabs',
      isTransient: true,
      kind: 'http',
      httpStatus: 503,
    })

    expect(transient.isTransient).toBe(true)
    expect(transient.kind).toBe('http')
    expect(transient.httpStatus).toBe(503)
    expect(transient.provider).toBe('elevenlabs')
  })

  it('preserves the underlying cause when supplied', () => {
    const cause = new TypeError('fetch failed')
    const error = new ProviderApiError('Network blip', {
      provider: 'suno',
      isTransient: true,
      kind: 'network',
      cause,
    })

    expect(error.cause).toBe(cause)
  })
})

describe('classifyHttpStatusAsTransient', () => {
  it('classifies 5xx responses as transient (upstream outage / overload)', () => {
    expect(classifyHttpStatusAsTransient(500)).toBe(true)
    expect(classifyHttpStatusAsTransient(502)).toBe(true)
    expect(classifyHttpStatusAsTransient(503)).toBe(true)
    expect(classifyHttpStatusAsTransient(504)).toBe(true)
    expect(classifyHttpStatusAsTransient(599)).toBe(true)
  })

  it('classifies 429 (rate limit) as transient', () => {
    // The whole point of the transient/actionable split is that a rate-limit
    // burst from a third-party API is operational noise, not an app bug —
    // it self-heals once the window resets, so do not page on-call.
    expect(classifyHttpStatusAsTransient(429)).toBe(true)
  })

  it('classifies 408 (request timeout) as transient', () => {
    expect(classifyHttpStatusAsTransient(408)).toBe(true)
  })

  it('classifies actionable 4xx responses as NOT transient', () => {
    // 400 / 401 / 403 / 404 / 422 are all "our request is wrong" — actionable
    // for us, so they MUST surface as Sentry Issues for triage.
    expect(classifyHttpStatusAsTransient(400)).toBe(false)
    expect(classifyHttpStatusAsTransient(401)).toBe(false)
    expect(classifyHttpStatusAsTransient(403)).toBe(false)
    expect(classifyHttpStatusAsTransient(404)).toBe(false)
    expect(classifyHttpStatusAsTransient(422)).toBe(false)
  })

  it('classifies 2xx / 3xx as NOT transient (defensive — should not reach here)', () => {
    expect(classifyHttpStatusAsTransient(200)).toBe(false)
    expect(classifyHttpStatusAsTransient(301)).toBe(false)
  })
})

describe('logProviderFailure', () => {
  let sink: TelemetrySinkHandle

  beforeEach(() => {
    sink = installTelemetrySink()
  })

  afterEach(() => {
    sink.uninstall()
  })

  const logged = () =>
    sink.entries.map(({ channel, scope, message, fields }) => ({ channel, scope, message, fields }))

  it('routes a transient ProviderApiError to the transient channel (Sentry Logs)', () => {
    const error = new ProviderApiError('ElevenLabs API error (503): Service Unavailable', {
      provider: 'elevenlabs',
      isTransient: true,
      kind: 'http',
      httpStatus: 503,
    })

    logProviderFailure('[SFX] Generation failed', error)

    expect(logged()).toEqual([
      {
        channel: 'transient',
        scope: 'provider',
        message: '[SFX] Generation failed',
        fields: { message: 'ElevenLabs API error (503): Service Unavailable' },
      },
    ])
  })

  it('routes an actionable ProviderApiError to an incident (Sentry Issues)', () => {
    const error = new ProviderApiError('ElevenLabs API error (401): Invalid API key', {
      provider: 'elevenlabs',
      isTransient: false,
      kind: 'http',
      httpStatus: 401,
    })

    logProviderFailure('[SFX] Generation failed', error)

    expect(logged()).toEqual([
      {
        channel: 'incident',
        scope: 'provider',
        message: '[SFX] Generation failed',
        fields: { message: 'ElevenLabs API error (401): Invalid API key' },
      },
    ])
  })

  it('routes a plain Error (unknown shape) to an incident (defensive)', () => {
    logProviderFailure('[SFX] Generation failed', new Error('database write rejected'))

    sink.expectTelemetry({
      channel: 'incident',
      fieldsContaining: { message: 'database write rejected' },
    })
  })

  it('routes a non-Error rejection (a string) to an incident', () => {
    logProviderFailure('[MUSIC] Poll failed for task task-1', 'unexpected non-error rejection')

    sink.expectTelemetry({
      channel: 'incident',
      message: '[MUSIC] Poll failed for task task-1',
      fieldsContaining: { message: 'unexpected non-error rejection' },
    })
  })

  it('routes a transient ProviderApiError of kind network to the transient channel', () => {
    // The network-blip path skips HTTP status entirely: the catch around `fetch` wraps the
    // underlying TypeError. logProviderFailure still honours `isTransient` regardless of `kind`.
    const error = new ProviderApiError('Suno network error: Failed to fetch', {
      provider: 'suno',
      isTransient: true,
      kind: 'network',
      cause: new TypeError('Failed to fetch'),
    })

    logProviderFailure('[MUSIC] Generation submit failed', error)

    expect(sink.entries.map((entry) => entry.channel)).toEqual(['transient'])
  })
})
