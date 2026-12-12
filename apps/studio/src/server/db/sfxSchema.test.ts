import { getTableName } from 'drizzle-orm'
import { describe, it, expect } from 'vitest'
import { createSfxDatabase } from './sfxClient'
import { studioSfxJobs, studioFavourites } from './sfxSchema'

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

describe('studioSfxJobs', () => {
  it('has the correct table name', () => {
    expect(getTableName(studioSfxJobs)).toBe('studioSfxJobs')
  })

  it('has 14 columns', () => {
    const columns = Object.keys(studioSfxJobs)
    expect(columns).toHaveLength(14)
    expect(columns).toContain('id')
    expect(columns).toContain('game')
    expect(columns).toContain('prompt')
    expect(columns).toContain('duration')
    expect(columns).toContain('status')
    expect(columns).toContain('assetKey')
    expect(columns).toContain('audioUrl')
    expect(columns).toContain('error')
    expect(columns).toContain('createdAt')
    expect(columns).toContain('updatedAt')
    expect(columns).toContain('createdBy')
    expect(columns).toContain('model')
    expect(columns).toContain('seed')
    expect(columns).toContain('loop')
  })
})

describe('studioFavourites', () => {
  it('has the correct table name', () => {
    expect(getTableName(studioFavourites)).toBe('studioFavourites')
  })
})

describe('createSfxDatabase', () => {
  it('creates a valid Drizzle client', () => {
    const database = createSfxDatabase(mockD1)

    expect(database).toBeDefined()
    expect(database).toHaveProperty('select')
    expect(database).toHaveProperty('insert')
    expect(database).toHaveProperty('update')
    expect(database).toHaveProperty('delete')
  })
})
