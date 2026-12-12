import { describe, expect, it } from 'vitest'
import { countQueueStats } from './queueStats'

describe('countQueueStats', () => {
  it('counts every job once under its queue status', () => {
    const stats = countQueueStats([
      { status: 'pending' },
      { status: 'queued' },
      { status: 'queued' },
      { status: 'claimed' },
      { status: 'done' },
      { status: 'failed' },
    ])

    expect(stats).toEqual({ total: 6, pending: 1, queued: 2, claimed: 1, done: 1, failed: 1 })
  })

  it('reports zeroes for an empty queue', () => {
    expect(countQueueStats([])).toEqual({
      total: 0,
      pending: 0,
      queued: 0,
      claimed: 0,
      done: 0,
      failed: 0,
    })
  })
})
