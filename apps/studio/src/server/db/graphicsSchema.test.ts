import { getTableName, getTableColumns } from 'drizzle-orm'
import { describe, it, expect, vi } from 'vitest'
import { createGraphicsDatabase } from './graphicsClient'
import {
  graphicsJobs,
  studioModels,
  studioTaskProfiles,
  studioWorkerContributions,
  studioWorkers,
  workerLogs,
  studioFavourites,
} from './graphicsSchema'

describe('studio-graphics schema', () => {
  describe('table names', () => {
    it('exposes graphicsJobs with correct table name', () => {
      expect(getTableName(graphicsJobs)).toBe('graphicsJobs')
    })

    it('exposes studioWorkers with correct table name', () => {
      expect(getTableName(studioWorkers)).toBe('studioWorkers')
    })

    it('exposes workerLogs with correct table name', () => {
      expect(getTableName(workerLogs)).toBe('workerLogs')
    })

    it('re-exports studioFavourites with correct table name', () => {
      expect(getTableName(studioFavourites)).toBe('studioFavourites')
    })

    it('exposes studioModels with correct table name', () => {
      expect(getTableName(studioModels)).toBe('studioModels')
    })

    it('exposes studioTaskProfiles with correct table name', () => {
      expect(getTableName(studioTaskProfiles)).toBe('studioTaskProfiles')
    })
  })

  describe('column counts', () => {
    it('defines 31 columns on graphicsJobs', () => {
      // 19 original columns + `modelSource` + `profileKey` + `resultExt` + `resolvedAt`,
      // `resolvedBy` and `resolution` (0012) + `progressJson` (0018) + `maker` (0024)
      // + `retryAt` (0025) + `failedOn` (0026) + `losses` (0034) + `queuedAt`.
      const columns = getTableColumns(graphicsJobs)
      expect(Object.keys(columns)).toHaveLength(31)
    })

    it('defines 25 columns on studioWorkers', () => {
      // 18 original columns + `paused` + `pausedAt` (0062) + `pauseReason` + `pausedBy` (0073)
      // + `machineId` (0084) + `ownerUid` (0027) + `mayLendTo` (0041).
      const columns = getTableColumns(studioWorkers)
      expect(Object.keys(columns)).toHaveLength(25)
    })

    it('defines 5 columns on studioWorkerContributions', () => {
      // `workerId`, `machineId`, `kind`, `day`, `jobs` (0084, worker-pool.md#contribution).
      expect(Object.keys(getTableColumns(studioWorkerContributions))).toHaveLength(5)
    })

    it('defines 7 columns on workerLogs', () => {
      const columns = getTableColumns(workerLogs)
      expect(Object.keys(columns)).toHaveLength(7)
    })

    it('defines 18 columns on studioModels', () => {
      const columns = getTableColumns(studioModels)
      expect(Object.keys(columns)).toHaveLength(18)
    })

    it('defines 11 columns on studioTaskProfiles', () => {
      const columns = getTableColumns(studioTaskProfiles)
      expect(Object.keys(columns)).toHaveLength(11)
    })
  })
})

describe('createGraphicsDatabase', () => {
  it('creates a valid database client', () => {
    const mockD1 = {
      prepare: vi.fn(),
      dump: vi.fn(),
      batch: vi.fn(),
      exec: vi.fn(),
    } as unknown as D1Database

    const database = createGraphicsDatabase(mockD1)
    expect(database).toBeDefined()
    expect(database.query).toBeDefined()
  })
})
