import { describe, it, expect, vi, beforeEach } from 'vitest'
import { decodeValue } from '../../shared/kernel/testing'
import { decodeAssetMeta, type AssetMeta } from '../../shared/types/asset'
import { uploadAsset } from './uploadAsset'

type StoredObject = { body: ArrayBuffer; contentType?: string | undefined; etag: string }

type PutConditional = { etagMatches?: string; etagDoesNotMatch?: string }

/** Whether an R2 `onlyIf` precondition holds for the object currently stored (if any). */
const conditionHolds = (onlyIf: PutConditional | undefined, current: StoredObject | undefined) => {
  if (!onlyIf) return true
  if (onlyIf.etagMatches !== undefined && current?.etag !== onlyIf.etagMatches) return false
  if (onlyIf.etagDoesNotMatch === '*' && current) return false
  if (onlyIf.etagDoesNotMatch !== undefined && current?.etag === onlyIf.etagDoesNotMatch) {
    return false
  }
  return true
}

/** A stored `_meta.json` read through the decoder the studio reads it with. */
const decodeStoredMeta = (entry: StoredObject | undefined): AssetMeta => {
  if (!entry) throw new Error('no _meta.json stored')
  return decodeValue(decodeAssetMeta, JSON.parse(new TextDecoder().decode(entry.body)))
}

const toArrayBuffer = async (value: unknown): Promise<ArrayBuffer> => {
  if (value instanceof ArrayBuffer) return value
  if (typeof value === 'string') return new TextEncoder().encode(value).buffer as ArrayBuffer
  return new Response(value as ReadableStream).arrayBuffer()
}

/** In-memory R2 fake honouring etags and conditional puts (`put` resolves null on a failed precondition). */
const createMockBucket = () => {
  const store = new Map<string, StoredObject>()
  let etagCounter = 0

  const bucket = {
    get: vi.fn(async (key: string) => {
      const entry = store.get(key)
      if (!entry) return null
      return {
        etag: entry.etag,
        body: entry.body,
        json: async (): Promise<unknown> => JSON.parse(new TextDecoder().decode(entry.body)),
        text: async () => new TextDecoder().decode(entry.body),
        arrayBuffer: async () => entry.body,
      }
    }),
    put: vi.fn(
      async (
        key: string,
        value: unknown,
        options?: { httpMetadata?: { contentType?: string }; onlyIf?: PutConditional },
      ) => {
        const buffer = await toArrayBuffer(value)
        if (!conditionHolds(options?.onlyIf, store.get(key))) return null
        etagCounter += 1
        const entry = {
          body: buffer,
          contentType: options?.httpMetadata?.contentType,
          etag: `etag-${etagCounter}`,
        }
        store.set(key, entry)
        return { key, etag: entry.etag }
      },
    ),
    head: vi.fn(async (key: string) => (store.has(key) ? {} : null)),
    delete: vi.fn(async (key: string) => store.delete(key)),
    list: vi.fn(async () => ({ objects: [], truncated: false })),
  }

  const seed = (key: string, body: string, contentType?: string) => {
    etagCounter += 1
    store.set(key, {
      body: new TextEncoder().encode(body).buffer as ArrayBuffer,
      contentType,
      etag: `etag-${etagCounter}`,
    })
  }

  return { bucket: bucket as unknown as R2Bucket, fake: bucket, store, seed }
}

describe('uploadAsset', () => {
  let bucket: R2Bucket
  let fake: ReturnType<typeof createMockBucket>['fake']
  let store: Map<string, StoredObject>
  let seed: (key: string, body: string, contentType?: string) => void

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-10T14:00:00.000Z'))
    const mock = createMockBucket()
    bucket = mock.bucket
    fake = mock.fake
    store = mock.store
    seed = mock.seed
  })

  it('creates v1 on first upload', async () => {
    const data = new TextEncoder().encode('image-data').buffer as ArrayBuffer

    const result = await uploadAsset(bucket, {
      game: 'game-of-elements',
      type: 'creatures',
      name: 'golem-stone',
      data,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'uid123',
    })

    expect(result.version).toBe(1)
    expect(result.versionedKey).toBe('game-of-elements/creatures/golem-stone/v1.webp')
    expect(result.latestKey).toBe('game-of-elements/creatures/golem-stone/latest.webp')

    // Check meta was written
    const metaEntry = store.get('game-of-elements/creatures/golem-stone/_meta.json')
    expect(metaEntry).toBeDefined()
    const meta = decodeStoredMeta(metaEntry)
    expect(meta.currentVersion).toBe(1)
    expect(meta.versions).toHaveLength(1)
    expect(meta.versions[0]).toEqual({
      version: 1,
      createdAt: '2026-02-10T14:00:00.000Z',
      createdBy: 'uid123',
    })
  })

  it('increments version on subsequent upload', async () => {
    // Seed existing meta
    const existingMeta: AssetMeta = {
      currentVersion: 2,
      versions: [
        { version: 1, createdAt: '2026-01-01T00:00:00.000Z', createdBy: 'uid1' },
        { version: 2, createdAt: '2026-01-15T00:00:00.000Z', createdBy: 'uid2' },
      ],
    }
    seed(
      'game-of-elements/creatures/golem-stone/_meta.json',
      JSON.stringify(existingMeta),
      'application/json',
    )

    const data = new TextEncoder().encode('new-image-data').buffer as ArrayBuffer

    const result = await uploadAsset(bucket, {
      game: 'game-of-elements',
      type: 'creatures',
      name: 'golem-stone',
      data,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'uid456',
    })

    expect(result.version).toBe(3)
    expect(result.versionedKey).toBe('game-of-elements/creatures/golem-stone/v3.webp')

    // Check meta was updated
    const metaEntry = store.get('game-of-elements/creatures/golem-stone/_meta.json')
    const meta = decodeStoredMeta(metaEntry)
    expect(meta.currentVersion).toBe(3)
    expect(meta.versions).toHaveLength(3)
    expect(meta.versions[2]).toEqual({
      version: 3,
      createdAt: '2026-02-10T14:00:00.000Z',
      createdBy: 'uid456',
    })
  })

  it('writes both versioned and latest keys', async () => {
    const data = new TextEncoder().encode('img').buffer as ArrayBuffer

    await uploadAsset(bucket, {
      game: 'game-of-elements',
      type: 'creatures',
      name: 'golem-stone',
      data,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'uid123',
    })

    expect(store.has('game-of-elements/creatures/golem-stone/v1.webp')).toBe(true)
    expect(store.has('game-of-elements/creatures/golem-stone/latest.webp')).toBe(true)
  })

  it('writes latest from the source data without re-reading the just-written versioned object', async () => {
    // The old copy-via-get path (put versioned -> get versioned -> put latest) triggered R2
    // "simultaneous reads on the same object" (10058) by reading a hot, just-written key. The
    // latest copy must come straight from the in-memory source data instead.
    const data = new TextEncoder().encode('img').buffer as ArrayBuffer

    await uploadAsset(bucket, {
      game: 'game-of-elements',
      type: 'creatures',
      name: 'golem-stone',
      data,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'uid123',
    })

    const getKeys = fake.get.mock.calls.map(([key]) => key)
    expect(getKeys).not.toContain('game-of-elements/creatures/golem-stone/v1.webp')
    expect(store.has('game-of-elements/creatures/golem-stone/latest.webp')).toBe(true)
  })

  it('retries transient R2 errors and still writes both keys', async () => {
    // Use real timers (the retry backoff schedules via setTimeout) and pin jitter to 0 so the
    // backoff resolves on the next macrotask instead of a real delay.
    vi.useRealTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const data = new TextEncoder().encode('img').buffer as ArrayBuffer

    // Fail the first put attempt with a transient 10058 rate-limit; the retry then uses the base
    // mock implementation and succeeds.
    fake.put.mockRejectedValueOnce(
      new Error('put: Reduce your concurrent request rate for the same object. (10058)'),
    )

    const result = await uploadAsset(bucket, {
      game: 'game-of-elements',
      type: 'creatures',
      name: 'golem-stone',
      data,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'uid123',
    })

    expect(result.version).toBe(1)
    expect(store.has('game-of-elements/creatures/golem-stone/v1.webp')).toBe(true)
    expect(store.has('game-of-elements/creatures/golem-stone/latest.webp')).toBe(true)
  })

  const ASSET_DIR = 'game-of-elements/creatures/golem-stone'
  const params = (createdBy: string, body: string) => ({
    game: 'game-of-elements',
    type: 'creatures',
    name: 'golem-stone',
    data: new TextEncoder().encode(body).buffer as ArrayBuffer,
    contentType: 'image/webp',
    ext: 'webp',
    createdBy,
  })
  const readMeta = (): AssetMeta => decodeStoredMeta(store.get(`${ASSET_DIR}/_meta.json`))
  const readBody = (key: string) => new TextDecoder().decode(store.get(key)!.body)

  it('takes the next unused version after a rollback instead of overwriting one', async () => {
    const rolledBack: AssetMeta = {
      currentVersion: 1,
      versions: [
        { version: 1, createdAt: '2026-01-01T00:00:00.000Z', createdBy: 'uid1' },
        { version: 2, createdAt: '2026-01-02T00:00:00.000Z', createdBy: 'uid1' },
        { version: 3, createdAt: '2026-01-03T00:00:00.000Z', createdBy: 'uid1' },
      ],
    }
    seed(`${ASSET_DIR}/_meta.json`, JSON.stringify(rolledBack), 'application/json')
    seed(`${ASSET_DIR}/v2.webp`, 'second')

    const result = await uploadAsset(bucket, params('uid2', 'fourth'))

    expect(result.version).toBe(4)
    expect(readBody(`${ASSET_DIR}/v2.webp`)).toBe('second')
    const meta = readMeta()
    expect(meta.currentVersion).toBe(4)
    expect(meta.versions.map((entry) => entry.version)).toEqual([1, 2, 3, 4])
  })

  it('never overwrites a version object that exists without a meta entry', async () => {
    seed(`${ASSET_DIR}/v1.webp`, 'orphan')

    const result = await uploadAsset(bucket, params('uid1', 'fresh'))

    expect(result.version).toBe(2)
    expect(readBody(`${ASSET_DIR}/v1.webp`)).toBe('orphan')
    expect(readMeta().versions.map((entry) => entry.version)).toEqual([2])
  })

  it('keeps every concurrent upload of one asset as its own version and meta entry', async () => {
    const results = await Promise.all([
      uploadAsset(bucket, params('uid-a', 'from-a')),
      uploadAsset(bucket, params('uid-b', 'from-b')),
      uploadAsset(bucket, params('uid-c', 'from-c')),
    ])

    const versions = results.map((result) => result.version).toSorted((left, right) => left - right)
    expect(versions).toEqual([1, 2, 3])
    for (const [index, result] of results.entries()) {
      expect(readBody(result.versionedKey)).toBe(['from-a', 'from-b', 'from-c'][index])
    }
    const meta = readMeta()
    expect(meta.versions.map((entry) => entry.version)).toEqual([1, 2, 3])
    expect(meta.versions.map((entry) => entry.createdBy).toSorted()).toEqual([
      'uid-a',
      'uid-b',
      'uid-c',
    ])
  })
})
