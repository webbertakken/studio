import { describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../../shared/kernel/testing'
import { jobStatusOf } from './jobStatus'

describe('jobStatusOf', () => {
  it('reads the statuses this build knows', () => {
    expect(jobStatusOf('queued')).toBe('queued')
    expect(jobStatusOf('done')).toBe('done')
  })

  it('reads an older build\u2019s running as claimed', () => {
    expect(jobStatusOf('running')).toBe('claimed')
  })

  it('reads an unknown status as pending, logged', () => {
    const sink = installTelemetrySink()
    expect(jobStatusOf('teleported')).toBe('pending')
    sink.expectTelemetry({ channel: 'degraded', scope: 'graphicsQueue' })
    sink.uninstall()
  })
})
