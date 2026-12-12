// Rules: architecture.md (Observability): four channels, one JSON line per entry, typed scopes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installTelemetrySink } from '../test/telemetrySink'
import { consoleTelemetrySink, telemetry } from './telemetry'

const sink = installTelemetrySink()

afterEach(() => {
  sink.clear()
  vi.restoreAllMocks()
})

describe('telemetry', () => {
  it('lifts a caught error out of the fields into its own slot', () => {
    const error = new Error('boom')
    telemetry.incident('http', 'unhandled error', { error, path: '/x' })
    expect(sink.entries).toEqual([
      {
        channel: 'incident',
        scope: 'http',
        message: 'unhandled error',
        fields: { path: '/x' },
        error,
      },
    ])
  })

  it('emits a once-keyed entry only once', () => {
    telemetry.degraded('codec', 'newer value', {}, { once: 'codec:a' })
    telemetry.degraded('codec', 'newer value', {}, { once: 'codec:a' })
    expect(sink.entries).toHaveLength(1)
  })

  it('emits a change-only entry only when its message or fields change', () => {
    telemetry.trace('workers', 'live', { count: 1 }, { changeOnly: 'live' })
    telemetry.trace('workers', 'live', { count: 1 }, { changeOnly: 'live' })
    telemetry.trace('workers', 'live', { count: 2 }, { changeOnly: 'live' })
    expect(sink.entries.map((entry) => entry.fields)).toEqual([{ count: 1 }, { count: 2 }])
  })

  it('logs a background rejection on the channel it names', async () => {
    const failure = new Error('gone')
    telemetry.background('queue', 'notify', Promise.reject(failure), { onFailure: 'incident' })
    await vi.waitFor(() => expect(sink.entries).toHaveLength(1))
    sink.expectTelemetry({ channel: 'incident', scope: 'queue', message: 'notify failed:' })
    expect(sink.entries[0]?.error).toBe(failure)
  })

  it('ignores a background call without a promise', () => {
    telemetry.background('queue', 'notify', undefined)
    expect(sink.entries).toEqual([])
  })

  it('writes one JSON line per entry, an incident to console.error with its error serialised', () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const infoLog = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const warnLog = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    consoleTelemetrySink({
      channel: 'incident',
      scope: 'http',
      message: 'm',
      error: new Error('e'),
    })
    consoleTelemetrySink({ channel: 'trace', scope: 'http', message: 't' })
    consoleTelemetrySink({ channel: 'transient', scope: 'r2', message: 'w' })
    const line: unknown = errorLog.mock.calls[0]?.[0]
    expect(JSON.parse(String(line))).toMatchObject({
      channel: 'incident',
      scope: 'http',
      error: { name: 'Error', message: 'e' },
    })
    expect(infoLog).toHaveBeenCalledOnce()
    expect(warnLog).toHaveBeenCalledOnce()
  })
})
