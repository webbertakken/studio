import { getTableName } from 'drizzle-orm'
import { describe, it, expect } from 'vitest'
import { createMusicDatabase } from './musicClient'
import { studioMusicJobs, studioFavourites } from './musicSchema'

const mockD1 = {
  prepare: () => ({
    bind: () => ({ all: async () => ({ results: [] }), run: async () => ({}) }),
    all: async () => ({ results: [] }),
    run: async () => ({}),
    first: async () => null,
    raw: async () => [],
  }),
  batch: async () => [],
  exec: async () => ({ count: 0, duration: 0 }),
  dump: async () => new ArrayBuffer(0),
} as unknown as D1Database

describe('table names', () => {
  it('exposes studioMusicJobs with correct table name', () => {
    expect(getTableName(studioMusicJobs)).toBe('studioMusicJobs')
  })

  it('exposes studioFavourites with correct table name', () => {
    expect(getTableName(studioFavourites)).toBe('studioFavourites')
  })
})

describe('studioMusicJobs', () => {
  it("has 25 columns: a song's model, seed, settings, plan, title and cover beside Suno's", () => {
    const columns = Object.keys(studioMusicJobs)
    expect(columns).toHaveLength(25)
    expect(columns).toEqual(
      expect.arrayContaining(['model', 'seed', 'settingsJson', 'planJson', 'title', 'coverKey']),
    )
  })
})

describe('createMusicDatabase', () => {
  it('creates a valid Drizzle client', () => {
    const database = createMusicDatabase(mockD1)

    expect(database).toBeDefined()
    expect(database).toHaveProperty('select')
    expect(database).toHaveProperty('insert')
    expect(database).toHaveProperty('update')
    expect(database).toHaveProperty('delete')
  })
})
