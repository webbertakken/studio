import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../../shared/kernel/testing'
import type { HostedGateway } from './gateway'
import { runHostedSweep } from './sweep'

let sink: ReturnType<typeof installTelemetrySink>
beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

const gatewayWith = (sweep: HostedGateway['sweep']): HostedGateway => ({
  submit: async () => {
    throw new Error('not used')
  },
  advance: async () => null,
  sweep,
})

describe('runHostedSweep', () => {
  it('sweeps the calls in flight', async () => {
    let swept = 0
    await runHostedSweep(() =>
      gatewayWith(async () => {
        swept += 1
        return { advanced: 0 }
      }),
    )

    expect(swept).toBe(1)
  })

  it('logs a failed sweep instead of throwing', async () => {
    await expect(
      runHostedSweep(() =>
        gatewayWith(async () => {
          throw new Error('D1 unavailable')
        }),
      ),
    ).resolves.toBeUndefined()

    sink.expectTelemetry({
      channel: 'transient',
      scope: 'ftdHosted',
      message: 'hosted sweep failed',
    })
  })
})
