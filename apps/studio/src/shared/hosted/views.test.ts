import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../test/telemetrySink'
import {
  decodeHostedProviderAnswer,
  decodeHostedProvidersAnswer,
  type HostedCallView,
  type HostedProviderView,
} from './views'

const call: HostedCallView = {
  id: 'job-1',
  modelId: 'flux-3',
  mode: 'removal',
  status: 'refused',
  reason: 'cap-reached',
  error: "Black Forest Labs's monthly cap is reached",
  costMicroUsd: 0,
  estimateMicroUsd: 24_000,
  createdAt: '2026-10-07T08:05:00.000Z',
}

const running: HostedCallView = {
  ...call,
  id: 'job-2',
  status: 'submitted',
  reason: null,
  error: null,
  costMicroUsd: null,
}

const bfl: HostedProviderView = {
  provider: 'bfl',
  label: 'Black Forest Labs',
  configured: true,
  capCents: 1000,
  capUpdatedBy: 'Webber',
  capUpdatedAt: '2026-10-07T00:00:00.000Z',
  spentMicroUsd: 8_695_652,
  calls: 12,
  refused: 1,
  failed: 0,
  recent: [call, running],
}

let sink: TelemetrySinkHandle
beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => {
  sink.uninstall()
})

describe('decodeHostedProvidersAnswer', () => {
  it('reads the providers as the settings route answers them', () => {
    const answer = { month: '2026-10', providers: [bfl] }
    expect(decodeHostedProvidersAnswer(answer)).toEqual({ ok: true, value: answer })
  })

  it('drops a newer provider, logged once', () => {
    const answer = { month: '2026-10', providers: [{ ...bfl, provider: 'fal' }, bfl] }
    expect(decodeHostedProvidersAnswer(answer)).toEqual({
      ok: true,
      value: { month: '2026-10', providers: [bfl] },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'hosted provider', path: '[0].provider', outcome: 'dropped' },
    })
  })

  it('drops a call of a newer status or mode, logged once', () => {
    const recent = [{ ...call, status: 'cancelled' }, running, { ...call, mode: 'upscale' }]
    const answer = { month: '2026-10', providers: [{ ...bfl, recent }] }
    expect(decodeHostedProvidersAnswer(answer)).toEqual({
      ok: true,
      value: { month: '2026-10', providers: [{ ...bfl, recent: [running] }] },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'hosted call', path: '[0].status', outcome: 'dropped' },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'hosted call', path: '[2].mode', outcome: 'dropped' },
    })
  })

  it('reads a newer reason as none, logged once', () => {
    const answer = {
      month: '2026-10',
      providers: [{ ...bfl, recent: [{ ...call, reason: 'banned' }] }],
    }
    expect(decodeHostedProvidersAnswer(answer)).toEqual({
      ok: true,
      value: { month: '2026-10', providers: [{ ...bfl, recent: [{ ...call, reason: null }] }] },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'hosted call reason', fallback: null },
    })
  })

  it('refuses a misshapen spend by its path', () => {
    const answer = { month: '2026-10', providers: [{ ...bfl, spentMicroUsd: '8' }] }
    const result = decodeHostedProvidersAnswer(answer)
    expect(result.ok ? undefined : result.violation).toEqual({
      message: 'Expected number, got string',
      path: 'providers[0].spentMicroUsd',
    })
  })
})

describe('decodeHostedProviderAnswer', () => {
  it('reads the provider a cap save answers', () => {
    expect(decodeHostedProviderAnswer({ provider: bfl })).toEqual({
      ok: true,
      value: { provider: bfl },
    })
  })

  it('refuses an answer without its provider', () => {
    const result = decodeHostedProviderAnswer({ error: 'nope' })
    expect(result.ok ? undefined : result.violation).toEqual({
      message: 'Expected object, got undefined',
      path: 'provider',
    })
  })
})
