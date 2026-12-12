import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BucketUsage } from './bucketUsage'
import { assetDownloadRoutes, storageRoutes } from './storageRoutes'

/**
 * Mock R2 bucket whose `list()` paginates: each call returns up to one "page" and signals
 * `truncated` + a `cursor` until exhausted. Lets us prove the route walks every page.
 */
const makePaginatedBucket = (
  pages: ReadonlyArray<ReadonlyArray<{ key: string; size: number }>>,
) => {
  const list = vi.fn(async (options?: { cursor?: string }) => {
    const index = options?.cursor ? Number(options.cursor) : 0
    const objects = pages[index] ?? []
    const truncated = index < pages.length - 1
    return { objects, truncated, cursor: truncated ? String(index + 1) : undefined }
  })
  return { list }
}

const makeApp = () => new Hono().route('/', storageRoutes)

const developmentEnv = (bucket: ReturnType<typeof makePaginatedBucket>) => ({
  MODE: 'development',
  BYPASS_AUTH: 'true',
  STUDIO_ASSETS: bucket,
  STUDIO_DB: {},
})

describe('GET /storage/usage', () => {
  it('walks every R2 page and returns an aggregated usage report', async () => {
    const bucket = makePaginatedBucket([
      [
        { key: 'goe/creatures/golem/v1.webp', size: 1000 },
        { key: 'goe/creatures/golem/latest.webp', size: 1000 },
      ],
      [
        { key: 'goe/creatures/golem/v2.webp', size: 1500 },
        { key: 'bonaken/cards/ace/v1.png', size: 4000 },
      ],
    ])
    const app = makeApp()

    const response = await app.request('/storage/usage', {}, developmentEnv(bucket))
    expect(response.status).toBe(200)

    const usage = await response.json<BucketUsage>()
    expect(bucket.list).toHaveBeenCalledTimes(2)
    expect(usage.totalObjects).toBe(4)
    expect(usage.totalBytes).toBe(1000 + 1000 + 1500 + 4000)
    expect(usage.byKind.versioned.bytes).toBe(1000 + 1500 + 4000)
    expect(usage.byKind.latest.bytes).toBe(1000)
    expect(usage.byGame[0]!.name).toBe('bonaken')
    expect(usage.topAssets[0]!.prefix).toBe('bonaken/cards/ace')
  })

  it('handles an empty bucket', async () => {
    const bucket = makePaginatedBucket([[]])
    const app = makeApp()
    const response = await app.request('/storage/usage', {}, developmentEnv(bucket))
    expect(response.status).toBe(200)
    const usage = await response.json<BucketUsage>()
    expect(usage.totalObjects).toBe(0)
    expect(usage.totalBytes).toBe(0)
  })
})

describe('GET /assets/:game/:type/:name/latest.* (public download)', () => {
  beforeEach(() => {
    // Pin jitter to 0 so the retry backoff resolves on the next macrotask (fast + deterministic).
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const makeObject = (body: string) => ({
    body,
    etag: 'etag-1',
    httpMetadata: { contentType: 'image/webp' },
  })

  it('retries a transient R2 read (10058) and serves the object', async () => {
    // Reproduces STUDIO-WORKER-9: concurrent reads of the hot `latest.webp` alias trip R2's
    // per-object read limit. The download must ride out the blip, not surface a broken image.
    const get = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('get: Reduce your rate of simultaneous reads on the same object. (10058)'),
      )
      .mockResolvedValueOnce(makeObject('image-bytes'))
    const app = new Hono().route('/', assetDownloadRoutes)

    const response = await app.request(
      '/assets/findTheDifferences/served-left/some-id/latest.webp',
      {},
      { STUDIO_ASSETS: { get } },
    )

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('image-bytes')
    expect(get).toHaveBeenCalledTimes(2)
  })
})

describe('private asset keys', () => {
  it('never serves a Find the Differences source on either public route', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const app = new Hono().route('/', assetDownloadRoutes)
    const env = { STUDIO_ASSETS: { get } }
    expect(
      (await app.request('/assets/findTheDifferences/original/set-1/latest.webp', {}, env)).status,
    ).toBe(404)
    expect(
      (await app.request('/assets/findTheDifferences/variant-left/set-1/v2.webp', {}, env)).status,
    ).toBe(404)
    expect(
      (await app.request('/assets/findTheDifferences/image/job-1/extra/latest.webp', {}, env))
        .status,
    ).toBe(404)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('PUT /assets/:game/:type/:name/rollback', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('retries a transient put by replaying the buffered body (not a consumed stream)', async () => {
    const meta = {
      currentVersion: 2,
      versions: [
        { version: 1, createdAt: '2026-01-01T00:00:00.000Z', createdBy: 'a' },
        { version: 2, createdAt: '2026-01-02T00:00:00.000Z', createdBy: 'b' },
      ],
    }
    const versionedBytes = new TextEncoder().encode('v1-bytes').buffer
    const get = vi.fn(async (key: string) => {
      if (key.endsWith('_meta.json')) return { etag: 'meta-1', json: async () => meta }
      if (key === 'goe/creatures/golem/v1.png') {
        // R2Object body is a single-use stream — the route must buffer it via arrayBuffer() so the
        // retried put can replay the same bytes.
        return {
          arrayBuffer: async () => versionedBytes,
          httpMetadata: { contentType: 'image/png' },
        }
      }
      return null
    })
    const put = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('put: Reduce your concurrent request rate for the same object. (10058)'),
      )
      .mockResolvedValue({})
    const app = new Hono().route('/', storageRoutes)

    const response = await app.request(
      '/assets/goe/creatures/golem/rollback',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 1, ext: 'png' }),
      },
      { MODE: 'development', BYPASS_AUTH: 'true', STUDIO_ASSETS: { get, put }, STUDIO_DB: {} },
    )

    expect(response.status).toBe(200)
    const result = await response.json<{ rolledBackTo: number; latestKey: string }>()
    expect(result.rolledBackTo).toBe(1)
    // put called: latest (fail) -> latest (retry succeeds) -> _meta.json.
    const latestPuts = put.mock.calls.filter((call) => call[0] === 'goe/creatures/golem/latest.png')
    expect(latestPuts).toHaveLength(2)
  })

  it('keeps a version recorded between its meta read and write', async () => {
    const entry = (version: number) => ({
      version,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'a',
    })
    const before = { currentVersion: 2, versions: [entry(1), entry(2)] }
    const afterUpload = { currentVersion: 3, versions: [entry(1), entry(2), entry(3)] }
    const metaReads = [before, before, afterUpload]
    const get = vi.fn(async (key: string) => {
      if (key.endsWith('_meta.json')) {
        const meta = metaReads.shift() ?? afterUpload
        return { etag: `meta-v${meta.currentVersion}`, json: async () => meta }
      }
      return { arrayBuffer: async () => new ArrayBuffer(1), httpMetadata: {} }
    })
    const metaWrites: Array<{ body: unknown; onlyIf: unknown }> = []
    const put = vi.fn(async (key: string, value: string, options: { onlyIf?: R2Conditional }) => {
      if (!key.endsWith('_meta.json')) return {}
      metaWrites.push({ body: JSON.parse(value), onlyIf: options.onlyIf })
      // An upload rewrote _meta.json after this rollback read it: the stale-etag write fails.
      return options.onlyIf?.etagMatches === 'meta-v2' ? null : {}
    })
    const app = new Hono().route('/', storageRoutes)

    const response = await app.request(
      '/assets/goe/creatures/golem/rollback',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 1, ext: 'png' }),
      },
      { MODE: 'development', BYPASS_AUTH: 'true', STUDIO_ASSETS: { get, put }, STUDIO_DB: {} },
    )

    expect(response.status).toBe(200)
    expect(metaWrites.at(-1)).toEqual({
      body: { currentVersion: 1, versions: [entry(1), entry(2), entry(3)] },
      onlyIf: { etagMatches: 'meta-v3' },
    })
  })
})

describe('GET /assets/:game/:type/:name/versions', () => {
  it('reaches the authenticated version list behind the public download routes', async () => {
    const meta = { currentVersion: 1, versions: [{ version: 1, createdAt: 'x', createdBy: 'a' }] }
    const get = vi.fn(async (key: string) =>
      key === 'goe/creatures/golem/_meta.json' ? { json: async () => meta } : null,
    )
    const app = new Hono().route('/', assetDownloadRoutes).route('/', storageRoutes)

    const response = await app.request('/assets/goe/creatures/golem/versions', undefined, {
      MODE: 'development',
      BYPASS_AUTH: 'true',
      STUDIO_ASSETS: { get },
      STUDIO_DB: {},
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(meta)
  })
})
