import { describe, expect, it } from 'vitest'
import { classifyAssetKey, summariseBucketUsage } from './bucketUsage'

describe('classifyAssetKey', () => {
  it('classifies versioned, latest, meta, and other keys', () => {
    expect(classifyAssetKey('goe/creatures/golem/v3.webp')).toBe('versioned')
    expect(classifyAssetKey('goe/creatures/golem/v12.png')).toBe('versioned')
    expect(classifyAssetKey('goe/creatures/golem/latest.webp')).toBe('latest')
    expect(classifyAssetKey('goe/creatures/golem/_meta.json')).toBe('meta')
    expect(classifyAssetKey('stray-file.txt')).toBe('other')
  })
})

describe('summariseBucketUsage', () => {
  const objects = [
    { key: 'goe/creatures/golem/v1.webp', size: 1000 },
    { key: 'goe/creatures/golem/v2.webp', size: 1200 },
    { key: 'goe/creatures/golem/latest.webp', size: 1200 },
    { key: 'goe/creatures/golem/_meta.json', size: 50 },
    { key: 'bonaken/cards/ace/v1.png', size: 5000 },
    { key: 'bonaken/cards/ace/latest.png', size: 5000 },
    { key: 'bonaken/cards/ace/_meta.json', size: 50 },
  ]

  it('totals object count and bytes', () => {
    const usage = summariseBucketUsage(objects)
    expect(usage.totalObjects).toBe(7)
    expect(usage.totalBytes).toBe(1000 + 1200 + 1200 + 50 + 5000 + 5000 + 50)
  })

  it('splits bytes by kind, exposing versioned-history and duplicate-latest weight', () => {
    const usage = summariseBucketUsage(objects)
    expect(usage.byKind.versioned).toEqual({ objects: 3, bytes: 1000 + 1200 + 5000 })
    expect(usage.byKind.latest).toEqual({ objects: 2, bytes: 1200 + 5000 })
    expect(usage.byKind.meta).toEqual({ objects: 2, bytes: 100 })
    expect(usage.byKind.other).toEqual({ objects: 0, bytes: 0 })
  })

  it('groups by game, sorted by bytes descending', () => {
    const usage = summariseBucketUsage(objects)
    expect(usage.byGame.map((g) => g.name)).toEqual(['bonaken', 'goe'])
    expect(usage.byGame[0]).toEqual({ name: 'bonaken', objects: 3, bytes: 10050 })
  })

  it('surfaces the largest assets with their version counts', () => {
    const usage = summariseBucketUsage(objects)
    expect(usage.topAssets[0]).toEqual({
      prefix: 'bonaken/cards/ace',
      objects: 3,
      bytes: 10050,
      versions: 1,
    })
    expect(usage.topAssets[1]).toEqual({
      prefix: 'goe/creatures/golem',
      objects: 4,
      bytes: 3450,
      versions: 2,
    })
  })

  it('respects the top-asset limit', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      key: `game/type/asset${i}/v1.webp`,
      size: i,
    }))
    expect(summariseBucketUsage(many, 5).topAssets).toHaveLength(5)
  })

  it('handles an empty bucket', () => {
    const usage = summariseBucketUsage([])
    expect(usage.totalObjects).toBe(0)
    expect(usage.totalBytes).toBe(0)
    expect(usage.byGame).toEqual([])
    expect(usage.topAssets).toEqual([])
  })
})
