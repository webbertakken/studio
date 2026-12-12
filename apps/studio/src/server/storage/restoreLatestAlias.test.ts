import { describe, expect, it, vi } from 'vitest'
import { restoreLatestAlias } from './restoreLatestAlias'

/** A bucket holding versioned objects and the meta, recording every put. */
const bucketWith = (objects: Record<string, string>) => {
  const puts: Array<[string, string]> = []
  const bucket = {
    get: vi.fn(async (key: string) => {
      if (key.endsWith('_meta.json')) {
        return {
          etag: 'm',
          json: async () => ({
            currentVersion: 3,
            versions: [1, 2, 3].map((version) => ({ version, createdAt: 'T', createdBy: 'x' })),
          }),
        }
      }
      const body = objects[key]
      return body === undefined
        ? null
        : {
            arrayBuffer: async () => new TextEncoder().encode(body).buffer,
            httpMetadata: { contentType: 'image/webp' },
          }
    }),
    put: vi.fn(async (key: string, value: ArrayBuffer | string) => {
      puts.push([key, typeof value === 'string' ? value : new TextDecoder().decode(value)])
      return { etag: 'e' }
    }),
  }
  return { bucket: bucket as unknown as R2Bucket, puts }
}

describe('restoreLatestAlias', () => {
  it('puts the version a path names back on its latest alias', async () => {
    const { bucket, puts } = bucketWith({
      'findTheDifferences/variant-left/ps-1/v2.webp': 'v2-bytes',
    })
    const restored = await restoreLatestAlias(
      bucket,
      '/api/v1/generation/assets/findTheDifferences/variant-left/ps-1/latest.webp?v=2',
    )
    expect(restored).toBe(true)
    expect(puts[0]).toEqual(['findTheDifferences/variant-left/ps-1/latest.webp', 'v2-bytes'])
  })

  it('does nothing for a path with no version, or not a latest alias, or a missing version', async () => {
    const { bucket, puts } = bucketWith({})
    for (const path of [
      null,
      '/api/v1/generation/assets/findTheDifferences/variant-left/ps-1/latest.webp',
      '/api/v1/generation/assets/findTheDifferences/variant-left/ps-1/v2.webp',
      '/elsewhere/latest.webp?v=2',
      '/api/v1/generation/assets/findTheDifferences/variant-left/ps-1/latest.webp?v=9',
    ]) {
      expect(await restoreLatestAlias(bucket, path)).toBe(false)
    }
    expect(puts).toEqual([])
  })
})
