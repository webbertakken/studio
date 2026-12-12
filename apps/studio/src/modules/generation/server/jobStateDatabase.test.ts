import { objectContaining } from '../../../shared/kernel/testing'
import { describe, it, expect, vi } from 'vitest'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { loadJobState, persistJobState, deleteJobState } from './jobStateDatabase'

/**
 * Creates a Proxy-based chainable mock that returns itself for any unknown
 * property access, and resolves terminal calls from the provided terminators map.
 */
const makeChain = (
  terminators: Record<string, (...arguments_: unknown[]) => unknown>,
): Record<string, (...arguments_: unknown[]) => unknown> =>
  new Proxy(
    {},
    {
      get(_target, property: string) {
        if (property in terminators) return terminators[property]
        return (..._arguments: unknown[]) =>
          makeChain(terminators) as unknown as Record<string, (...arguments_: unknown[]) => unknown>
      },
    },
  )

describe('loadJobState', () => {
  it('returns a map of persisted rows keyed by id', async () => {
    const rows = [
      {
        id: 'job-1',
        gameId: 'test-game',
        status: 'done',
        generatedAt: '2026-01-01T00:00:00Z',
        model: 'z-image-turbo-q4_k_m.gguf',
        vramGbEstimate: 0,
        attempts: 0,
        lastError: null,
        updatedAt: '2026-01-01T00:00:00Z',
        prompt: null,
        generationMeta: null,
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
        completedAt: null,
        lastWorkerId: null,
      },
      {
        id: 'job-2',
        gameId: 'test-game',
        status: 'failed',
        generatedAt: null,
        model: null,
        vramGbEstimate: 12,
        attempts: 2,
        lastError: 'Provider timeout',
        updatedAt: '2026-01-01T01:00:00Z',
        prompt: null,
        generationMeta: null,
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
        completedAt: null,
        lastWorkerId: 'worker-a',
      },
    ]

    const database = {
      select: vi.fn().mockReturnValue(
        makeChain({
          from: () =>
            makeChain({
              where: async () => rows,
            }),
        }),
      ),
    } as unknown as GraphicsDatabase

    const result = await loadJobState(database, 'test-game')

    expect(database.select).toHaveBeenCalled()
    expect(result.size).toBe(2)
    expect(result.get('job-1')?.status).toBe('done')
    expect(result.get('job-2')?.lastError).toBe('Provider timeout')
  })

  it('returns an empty map when no rows exist', async () => {
    const database = {
      select: vi.fn().mockReturnValue(
        makeChain({
          from: () =>
            makeChain({
              where: async () => [],
            }),
        }),
      ),
    } as unknown as GraphicsDatabase

    const result = await loadJobState(database, 'nonexistent-game')

    expect(result.size).toBe(0)
  })
})

describe('persistJobState', () => {
  it('calls insert with upsert pattern', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      insert: vi.fn().mockReturnValue(
        makeChain({
          values: () => makeChain({ onConflictDoUpdate: () => makeChain({ run: runMock }) }),
        }),
      ),
    } as unknown as GraphicsDatabase

    await persistJobState(database, 'test-game', {
      id: 'job-1',
      status: 'done',
      attempts: 0,
      generatedAt: '2026-02-10T12:00:00Z',
      model: 'z-image-turbo-q4_k_m.gguf',
    })

    expect(database.insert).toHaveBeenCalledTimes(1)
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it('persists the manifest job profileKey', async () => {
    const valuesMock = vi.fn(() =>
      makeChain({ onConflictDoUpdate: () => makeChain({ run: vi.fn() }) }),
    )
    const database = {
      insert: vi.fn().mockReturnValue(makeChain({ values: valuesMock })),
    } as unknown as GraphicsDatabase

    await persistJobState(database, 'game-of-elements', {
      id: 't2-golem-stone',
      status: 'queued',
      attempts: 0,
      profileKey: 'creature-t2',
    })

    expect(valuesMock).toHaveBeenCalledWith(objectContaining({ profileKey: 'creature-t2' }))
  })

  it('handles optional fields defaulting to null', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      insert: vi.fn().mockReturnValue(
        makeChain({
          values: () => makeChain({ onConflictDoUpdate: () => makeChain({ run: runMock }) }),
        }),
      ),
    } as unknown as GraphicsDatabase

    await persistJobState(database, 'test-game', {
      id: 'job-2',
      status: 'failed',
      attempts: 3,
      lastError: 'API error',
    })

    expect(database.insert).toHaveBeenCalledTimes(1)
    expect(runMock).toHaveBeenCalledTimes(1)
  })
})

describe('deleteJobState', () => {
  it('deletes all rows for a game when no jobIds provided', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      delete: vi.fn().mockReturnValue(makeChain({ where: () => makeChain({ run: runMock }) })),
    } as unknown as GraphicsDatabase

    await deleteJobState(database, 'test-game')

    expect(database.delete).toHaveBeenCalledTimes(1)
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it('deletes all rows for a game when empty jobIds array provided', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      delete: vi.fn().mockReturnValue(makeChain({ where: () => makeChain({ run: runMock }) })),
    } as unknown as GraphicsDatabase

    await deleteJobState(database, 'test-game', [])

    expect(database.delete).toHaveBeenCalledTimes(1)
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it('deletes specific job IDs when provided', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      delete: vi.fn().mockReturnValue(makeChain({ where: () => makeChain({ run: runMock }) })),
    } as unknown as GraphicsDatabase

    await deleteJobState(database, 'test-game', ['job-1', 'job-3'])

    expect(database.delete).toHaveBeenCalledTimes(1)
    expect(runMock).toHaveBeenCalledTimes(1)
  })

  it('chunks large job ID arrays into batches of 90', async () => {
    const runMock = vi.fn().mockResolvedValue({ success: true })
    const database = {
      delete: vi.fn().mockReturnValue(makeChain({ where: () => makeChain({ run: runMock }) })),
    } as unknown as GraphicsDatabase

    const jobIds = Array.from({ length: 200 }, (_, index) => `job-${index}`)
    await deleteJobState(database, 'test-game', jobIds)

    // 200 IDs / 90 chunk size = 3 chunks
    expect(database.delete).toHaveBeenCalledTimes(3)
    expect(runMock).toHaveBeenCalledTimes(3)
  })
})
