import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../test/telemetrySink'
import {
  decodeProviderKeysAnswer,
  notConfiguredMessage,
  providerKeyStatus,
  toolsOff,
} from './providerKeys'

describe('providerKeyStatus', () => {
  it('names every provider key the studio uses and whether it is configured, never its value', () => {
    const statuses = providerKeyStatus({ BFL_API_KEY: 'secret-value', ELEVENLABS_API_KEY: '  ' })

    expect(statuses.map(({ secret, configured }) => [secret, configured])).toEqual([
      ['ELEVENLABS_API_KEY', false],
      ['APIFRAME_API_KEY', false],
      ['BFL_API_KEY', true],
      ['REPLICATE_API_TOKEN', false],
    ])
    expect(JSON.stringify(statuses)).not.toContain('secret-value')
  })
})

describe('toolsOff', () => {
  it('names the tools whose provider key is missing', () => {
    expect(toolsOff(providerKeyStatus({ ELEVENLABS_API_KEY: 'k' }))).toEqual(['music'])
  })

  it('names none when every tool key is set', () => {
    expect(toolsOff(providerKeyStatus({ ELEVENLABS_API_KEY: 'k', APIFRAME_API_KEY: 'k' }))).toEqual(
      [],
    )
  })
})

describe('notConfiguredMessage', () => {
  it('says which key is missing, in words a studio member can act on', () => {
    expect(notConfiguredMessage('ELEVENLABS_API_KEY')).toBe(
      'ELEVENLABS_API_KEY is not configured on this studio',
    )
  })
})

describe('decodeProviderKeysAnswer', () => {
  let sink: TelemetrySinkHandle
  beforeEach(() => {
    sink = installTelemetrySink()
  })
  afterEach(() => {
    sink.uninstall()
  })

  const keys = providerKeyStatus({ BFL_API_KEY: 'k' })

  it('reads the keys as the studio answers them', () => {
    expect(decodeProviderKeysAnswer({ keys })).toEqual({ ok: true, value: { keys } })
  })

  it('drops a newer key, logged once', () => {
    const newer = { ...keys[0], secret: 'OPENAI_API_KEY' }
    expect(decodeProviderKeysAnswer({ keys: [newer, ...keys] })).toEqual({
      ok: true,
      value: { keys },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'provider key', path: '[0].secret', outcome: 'dropped' },
    })
  })

  it('reads a key powering a newer tool as powering none, logged once', () => {
    const [first, ...rest] = keys
    const answer = { keys: [{ ...first, tool: 'video' }, ...rest] }
    expect(decodeProviderKeysAnswer(answer)).toEqual({
      ok: true,
      value: { keys: [{ ...first, tool: null }, ...rest] },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'provider key tool', fallback: null },
    })
  })

  it('refuses a key without its configured flag by its path', () => {
    const unflagged = {
      secret: 'BFL_API_KEY',
      provider: 'Black Forest Labs',
      usedFor: 'hosted image models',
      tool: null,
    }
    const result = decodeProviderKeysAnswer({ keys: [unflagged] })
    expect(result.ok ? undefined : result.violation).toEqual({
      message: 'Expected boolean, got undefined',
      path: 'keys[0].configured',
    })
  })
})
