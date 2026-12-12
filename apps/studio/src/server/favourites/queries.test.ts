import { describe, it, expect, vi } from 'vitest'
import { aPlayerUid } from '../../shared/kernel/testing'
import type { StudioDatabase } from '../db/studioClient'
import {
  addFavourite,
  removeFavourite,
  getUserFavourites,
  getFavouriteCount,
  getBulkFavouriteState,
} from './queries'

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

describe('favourites queries', () => {
  describe('addFavourite', () => {
    it('calls insert with correct values', async () => {
      const runMock = vi.fn().mockResolvedValue(undefined)
      const database = {
        insert: vi.fn().mockReturnValue(
          makeChain({
            values: () => makeChain({ onConflictDoNothing: () => makeChain({ run: runMock }) }),
          }),
        ),
      } as unknown as StudioDatabase

      await addFavourite(database, aPlayerUid('user1'), 'game/creatures/golem/v1.webp')
      expect(database.insert).toHaveBeenCalledTimes(1)
      expect(runMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('removeFavourite', () => {
    it('calls delete on the studioFavourites table', async () => {
      const runMock = vi.fn().mockResolvedValue(undefined)
      const database = {
        delete: vi.fn().mockReturnValue(makeChain({ where: () => makeChain({ run: runMock }) })),
      } as unknown as StudioDatabase

      await removeFavourite(database, aPlayerUid('user1'), 'game/creatures/golem/v1.webp')
      expect(database.delete).toHaveBeenCalledTimes(1)
      expect(runMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('getUserFavourites', () => {
    it('returns mapped asset paths from select result', async () => {
      const mockRows = [{ assetPath: 'path-a' }, { assetPath: 'path-b' }]
      const database = {
        select: vi.fn().mockReturnValue(
          makeChain({
            from: () =>
              makeChain({
                where: () =>
                  makeChain({
                    orderBy: () => makeChain({ all: async () => mockRows }),
                  }),
              }),
          }),
        ),
      } as unknown as StudioDatabase

      const result = await getUserFavourites(database, aPlayerUid('user1'))
      expect(result).toEqual(['path-a', 'path-b'])
    })
  })

  describe('getFavouriteCount', () => {
    it('returns the count from select result', async () => {
      const database = {
        select: vi.fn().mockReturnValue(
          makeChain({
            from: () =>
              makeChain({
                where: () => makeChain({ get: async () => ({ count: 5 }) }),
              }),
          }),
        ),
      } as unknown as StudioDatabase

      const result = await getFavouriteCount(database, 'path-a')
      expect(result).toBe(5)
    })

    it('returns 0 when result is undefined', async () => {
      const database = {
        select: vi.fn().mockReturnValue(
          makeChain({
            from: () =>
              makeChain({
                where: () => makeChain({ get: async () => undefined }),
              }),
          }),
        ),
      } as unknown as StudioDatabase

      const result = await getFavouriteCount(database, 'nonexistent')
      expect(result).toBe(0)
    })
  })

  describe('getBulkFavouriteState', () => {
    it('returns state and count for multiple paths', async () => {
      let selectCallCount = 0
      const database = {
        select: vi.fn().mockImplementation(() => {
          selectCallCount++
          const callNumber = selectCallCount
          return makeChain({
            from: () =>
              makeChain({
                where: () => {
                  if (callNumber === 1) {
                    return makeChain({
                      groupBy: () =>
                        makeChain({
                          all: async () => [
                            { assetPath: 'path-a', count: 2 },
                            { assetPath: 'path-b', count: 1 },
                          ],
                        }),
                    })
                  }
                  return makeChain({
                    all: async () => [{ assetPath: 'path-a' }, { assetPath: 'path-b' }],
                  })
                },
              }),
          })
        }),
      } as unknown as StudioDatabase

      const result = await getBulkFavouriteState(database, aPlayerUid('user1'), [
        'path-a',
        'path-b',
        'path-c',
      ])

      expect(result['path-a']).toEqual({ isFavourited: true, count: 2 })
      expect(result['path-b']).toEqual({ isFavourited: true, count: 1 })
      expect(result['path-c']).toEqual({ isFavourited: false, count: 0 })
    })

    it('returns empty record for empty paths array', async () => {
      const database = {} as unknown as StudioDatabase
      const result = await getBulkFavouriteState(database, aPlayerUid('user1'), [])
      expect(result).toEqual({})
    })
  })
})
