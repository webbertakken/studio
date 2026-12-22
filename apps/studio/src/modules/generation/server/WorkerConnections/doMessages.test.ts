import { describe, expect, it } from 'vitest'
import { DoMessage } from './doMessages'

describe('DoMessage.jobCreated', () => {
  const told = {
    jobId: 'j1',
    gameId: 'adhoc',
    model: 'flux',
    vramGbEstimate: 12,
    kind: 'image',
    modelSource: '{"kind":"huggingface"}',
  }

  it('keeps the task kind and model source the claim and the offer read', () => {
    expect(DoMessage.jobCreated(told)).toEqual({ ok: true, value: told })
  })

  it('reads a job whose model has no source', () => {
    const job = { ...told, modelSource: null }
    expect(DoMessage.jobCreated(job)).toEqual({ ok: true, value: job })
  })

  it.each(['kind', 'modelSource'] as const)(
    'refuses a job that does not say its %s: any worker would be offered it',
    (field) => {
      const { [field]: _unsaid, ...job } = told
      const decoded = DoMessage.jobCreated(job)
      expect(decoded.ok ? undefined : decoded.violation.path).toBe(field)
    },
  )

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
