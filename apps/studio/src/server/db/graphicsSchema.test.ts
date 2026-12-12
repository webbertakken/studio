import { getTableName, getTableColumns } from 'drizzle-orm'
import { describe, it, expect, vi } from 'vitest'
import { createGraphicsDatabase } from './graphicsClient'
import {
  graphicsJobs,
  studioGameSettings,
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

    it('exposes studioGameSettings with correct table name', () => {
      expect(getTableName(studioGameSettings)).toBe('studioGameSettings')
    })
  })

  describe('column counts', () => {
    it('defines 21 columns on graphicsJobs', () => {
      // 19 original columns + `modelSource` + `profileKey`.
      const columns = getTableColumns(graphicsJobs)
      expect(Object.keys(columns)).toHaveLength(21)
    })

    it('defines 23 columns on studioWorkers', () => {
      // 18 original columns + `paused` + `pausedAt` (0062) + `pauseReason` + `pausedBy` (0073)
      // + `machineId` (0084).
      const columns = getTableColumns(studioWorkers)
      expect(Object.keys(columns)).toHaveLength(23)
    })

    it('defines 5 columns on studioWorkerContributions', () => {
      // `workerId`, `machineId`, `kind`, `day`, `jobs` (0084, worker-pool.md#contribution).
      expect(Object.keys(getTableColumns(studioWorkerContributions))).toHaveLength(5)
    })

    it('defines 7 columns on workerLogs', () => {
      const columns = getTableColumns(workerLogs)
      expect(Object.keys(columns)).toHaveLength(7)
    })

    it('defines 17 columns on studioModels', () => {
      const columns = getTableColumns(studioModels)
      expect(Object.keys(columns)).toHaveLength(17)
    })

    it('defines 11 columns on studioTaskProfiles', () => {
      const columns = getTableColumns(studioTaskProfiles)
      expect(Object.keys(columns)).toHaveLength(11)
    })

    it('defines 7 columns on studioGameSettings', () => {
      const columns = getTableColumns(studioGameSettings)
      expect(Object.keys(columns)).toHaveLength(7)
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
