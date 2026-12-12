import { getTableName } from 'drizzle-orm'
import { describe, it, expect } from 'vitest'
import { createStudioDatabase } from '../../server/db/studioClient'
import { studioFavourites } from '../../server/db/studioSchema'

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

describe('studioFavourites', () => {
  it('has the correct table name', () => {
    expect(getTableName(studioFavourites)).toBe('studioFavourites')
  })

  it('has 3 columns', () => {
    const columns = Object.keys(studioFavourites)
    expect(columns).toHaveLength(3)
    expect(columns).toContain('uid')
    expect(columns).toContain('assetPath')
    expect(columns).toContain('createdAt')
  })
})

describe('createStudioDatabase', () => {
  it('creates a Drizzle client from a mock D1Database', () => {
    const database = createStudioDatabase(mockD1)

    expect(database).toBeDefined()
    expect(database).toHaveProperty('select')
    expect(database).toHaveProperty('insert')
    expect(database).toHaveProperty('update')
    expect(database).toHaveProperty('delete')
  })
})
