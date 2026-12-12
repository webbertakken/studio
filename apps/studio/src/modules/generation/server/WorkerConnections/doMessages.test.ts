import { describe, expect, it } from 'vitest'
import { DoMessage } from './doMessages'

describe('DoMessage.jobCreated', () => {
  it('keeps the task kind and model source the claim and the offer read', () => {
    const job = {
      jobId: 'j1',
      gameId: 'adhoc',
      model: 'flux',
      vramGbEstimate: 12,
      kind: 'image',
      modelSource: '{"kind":"huggingface"}',
    }
    expect(DoMessage.jobCreated(job)).toEqual({ ok: true, value: job })
  })

  it('reads a job without a kind or model source', () => {
    const job = { jobId: 'j1', gameId: 'adhoc', model: 'flux', vramGbEstimate: 12 }
    expect(DoMessage.jobCreated(job)).toEqual({ ok: true, value: job })
  })

  it('refuses a job without its id', () => {
    const decoded = DoMessage.jobCreated({ gameId: 'adhoc', model: 'flux', vramGbEstimate: 12 })
    expect(decoded.ok ? undefined : decoded.violation.path).toBe('jobId')
  })
})

describe('DoMessage.workerPaused', () => {
  it('reads a pause with or without its flag', () => {
    expect(DoMessage.workerPaused({ workerId: 'w1', paused: true })).toEqual({
      ok: true,
      value: { workerId: 'w1', paused: true },
    })
    expect(DoMessage.workerPaused({ workerId: 'w1' })).toEqual({
      ok: true,
      value: { workerId: 'w1' },
    })
  })
})
