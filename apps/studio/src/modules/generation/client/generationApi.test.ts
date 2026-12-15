// Rules: generation-queue.md, "Resolved failures".
import { describe, expect, it } from 'vitest'
import { newestFirst } from './generationApi'

describe('newestFirst', () => {
  it('lays resolved failures among the open runs by when each last changed', () => {
    const open = [
      { id: 'b', updatedAt: '2026-12-15T10:00:00Z' },
      { id: 'd', updatedAt: '2026-10-01T00:00:00Z' },
    ]
    const resolved = [
      { id: 'a', updatedAt: '2026-12-15T11:00:00Z' },
      { id: 'c', updatedAt: '2026-11-15T15:48:02.291Z' },
    ]
    expect(newestFirst(open, resolved).map((job) => job.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('keeps a run read twice once, and a run never changed last', () => {
    const open = [
      { id: 'a', updatedAt: null },
      { id: 'b', updatedAt: '2026-12-15T10:00:00Z' },
    ]
    const resolved = [{ id: 'b', updatedAt: '2026-12-15T10:00:00Z' }]
    expect(newestFirst(open, resolved).map((job) => job.id)).toEqual(['b', 'a'])
  })
})
