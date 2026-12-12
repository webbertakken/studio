import { describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../../shared/kernel/testing'
import { reportMissingProviderKeys } from './providerKeys'

describe('reportMissingProviderKeys', () => {
  it('logs a missing key with no tool by name, degraded, never a value', () => {
    const sink = installTelemetrySink()

    reportMissingProviderKeys({
      ELEVENLABS_API_KEY: 'secret-value',
      APIFRAME_API_KEY: 'other-value',
    })

    const event = sink.expectTelemetry({ channel: 'degraded', scope: 'providerKeys' })
    expect(event.fields?.missing).toEqual(['BFL_API_KEY', 'REPLICATE_API_TOKEN'])
    expect(JSON.stringify(sink.entries)).not.toMatch(/secret-value|other-value/)
  })

  // The studio hides a tool whose key is missing and says why, so it is a known state, not a fault.
  it('traces the tools that are off, never degraded', () => {
    const sink = installTelemetrySink()

    reportMissingProviderKeys({
      ELEVENLABS_API_KEY: 'k',
      BFL_API_KEY: 'k',
      REPLICATE_API_TOKEN: 'k',
    })

    const event = sink.expectTelemetry({ channel: 'trace', scope: 'providerKeys' })
    expect(event.fields?.toolsOff).toEqual(['music'])
    expect(sink.entries.filter((entry) => entry.channel === 'degraded')).toEqual([])
  })

  it('stays quiet when every key is configured', () => {
    const sink = installTelemetrySink()

    reportMissingProviderKeys({
      ELEVENLABS_API_KEY: 'k',
      APIFRAME_API_KEY: 'k',
      BFL_API_KEY: 'k',
      REPLICATE_API_TOKEN: 'k',
    })

    expect(sink.entries.filter((entry) => entry.scope === 'providerKeys')).toEqual([])
  })
})
