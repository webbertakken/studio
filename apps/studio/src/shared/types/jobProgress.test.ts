import { describe, expect, it } from 'vitest'
import { JobProgress } from './jobProgress'

const AT = '2026-12-21T12:00:00.000Z'

describe('JobProgress', () => {
  it('reads a well-formed stage from a frame, leaving its other fields out', () => {
    expect(
      JobProgress.stageOf({ type: 'progress', jobId: 'j', stage: 'refine', step: 2, steps: 3 }),
    ).toEqual({ stage: 'refine', step: 2, steps: 3 })
  })

  it('takes the first stage of one and the last of twenty', () => {
    expect(JobProgress.stageOf({ stage: 'shape', step: 1, steps: 1 })).not.toBeNull()
    expect(JobProgress.stageOf({ stage: 'last', step: 20, steps: 20 })).not.toBeNull()
  })

  it('refuses a stage that is unnamed, too long, out of order or not whole', () => {
    for (const bad of [
      null,
      'refine',
      { stage: '', step: 1, steps: 3 },
      { stage: 'x'.repeat(41), step: 1, steps: 3 },
      { stage: 7, step: 1, steps: 3 },
      { stage: 'refine', step: 0, steps: 3 },
      { stage: 'refine', step: 4, steps: 3 },
      { stage: 'refine', step: 1.5, steps: 3 },
      { stage: 'refine', step: 1, steps: 21 },
      { stage: 'refine', step: '1', steps: 3 },
      { stage: 'refine', step: 1 },
    ]) {
      expect(JobProgress.stageOf(bad)).toBeNull()
    }
  })

  it('says a stage as a list does', () => {
    expect(JobProgress.words({ stage: 'refine', step: 2, steps: 3 })).toBe('Refine, 2 of 3')
  })

  it('answers what a claimed job keeps, with the time it arrived', () => {
    const stored = JobProgress.stored({ stage: 'texture', step: 3, steps: 3 }, AT)

    expect(JobProgress.read('claimed', stored)).toEqual({
      stage: 'texture',
      step: 3,
      steps: 3,
      at: AT,
    })
  })

  it('names no stage for a job that waits, ended or failed, whatever its row keeps', () => {
    const stored = JobProgress.stored({ stage: 'texture', step: 3, steps: 3 }, AT)

    for (const status of ['pending', 'queued', 'done', 'failed']) {
      expect(JobProgress.read(status, stored)).toBeNull()
    }
  })

  it('names no stage when the row keeps none, or something unreadable', () => {
    expect(JobProgress.read('claimed', null)).toBeNull()
    expect(JobProgress.read('claimed', 'not json')).toBeNull()
    expect(JobProgress.read('claimed', '{"stage":"refine"}')).toBeNull()
  })
})
