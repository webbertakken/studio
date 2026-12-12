/**
 * Hono routes for R2 asset storage operations.
 *
 * Public (no auth):
 * GET /assets/:game/:type/:name/:version — download a versioned or latest asset
 * GET /assets/* — download any R2 key directly
 *
 * Authenticated:
 * POST /assets/upload — upload a new asset version (multipart form)
 * GET /assets/:game/:type/:name/versions — list all versions
 * PUT /assets/:game/:type/:name/rollback — rollback latest to a specified version
 */
import { Codec, decodedBody } from '../kernel'
import { Hono } from 'hono'
import { requireStudioAdmin } from '../auth/adminAccess'
import { forbidUnlessGameAccess } from '../auth/gameAccess'
import { studioAuthMiddleware } from '../auth/studioAuthMiddleware'
import type { StudioAuthEnv, StudioAuthContext } from '../auth/types'
import { getAssetMeta } from './assetMeta'
import { buildVersionedKey, buildLatestKey } from './assetPath'
import { summariseBucketUsage, type R2ObjectSummary } from './bucketUsage'
import { versionedCacheHeaders, latestCacheHeaders } from './cacheHeaders'
import { listVersions } from './downloadAsset'
import { isPrivateAssetKey } from './privateAssets'
import { rollbackLatest } from './restoreLatestAlias'
import { retryTransientR2Op } from './retryTransientR2Op'
import { uploadAsset } from './uploadAsset'

/** Environment bindings required by storage routes (extends auth env with R2) */
type StorageEnv = StudioAuthEnv & {
  STUDIO_ASSETS: R2Bucket
}

/** Extracts the Content-Type from an R2 object, falling back to octet-stream */
const getContentType = (object: R2Object): string =>
  object.httpMetadata?.contentType ?? 'application/octet-stream'

const VERSIONS_SEGMENT = 'versions'
const VERSIONS_LISTING = /\/assets\/[^/]+\/[^/]+\/[^/]+\/versions$/

/** The body of a rollback: the version the latest alias goes back to, and its file extension. */
const rollbackBody = Codec.object({ version: Codec.number, ext: Codec.string })

/** Public asset download routes — mount BEFORE auth middleware */
export const assetDownloadRoutes = new Hono<{ Bindings: StorageEnv }>()

  // Download versioned or latest asset by structured path
  .get('/assets/:game/:type/:name/:version', async (c, next) => {
    const { game, type, name, version } = c.req.param()
    // `versions` is the authenticated version list in `storageRoutes`, not a file.
    if (version === VERSIONS_SEGMENT) return next()

    // The "version" param is e.g. "v3.mp3" or "latest.mp3"
    const isLatest = version.startsWith('latest')
    const key = isLatest
      ? buildLatestKey(game, type, name, version.replace('latest.', ''))
      : buildVersionedKey(
          game,
          type,
          name,
          Number.parseInt(version.replace(/^v/, ''), 10),
          version.replace(/^v\d+\./, ''),
        )
    if (isPrivateAssetKey(key)) return c.notFound()

    // The `latest.*` alias is a single object read concurrently by every game client + the editor
    // + the reconcile loop, so it routinely trips R2's per-object read limit (10058) — retry the
    // transient blips instead of surfacing a broken image.
    const object = await retryTransientR2Op(() => c.env.STUDIO_ASSETS.get(key), {
      label: `get ${key}`,
    })
    if (!object) return c.notFound()

    const headers = isLatest ? latestCacheHeaders(object.etag) : versionedCacheHeaders()

    return new Response(object.body, {
      headers: { 'Content-Type': getContentType(object), ...headers },
    })
  })

  // Catch-all download: serve any R2 key directly
  .get('/assets/*', async (c, next) => {
    const path = c.req.path
    if (VERSIONS_LISTING.test(path)) return next()
    // Strip everything up to and including "/assets/" to get the R2 key
    const key = path.slice(path.indexOf('/assets/') + '/assets/'.length)
    if (!key || isPrivateAssetKey(key)) return c.notFound()

    const object = await retryTransientR2Op(() => c.env.STUDIO_ASSETS.get(key), {
      label: `get ${key}`,
    })
    if (!object) return c.notFound()

    const isVersioned = /\/v\d+\.\w+$/.test(key)
    const headers = isVersioned ? versionedCacheHeaders() : latestCacheHeaders(object.etag)

    return new Response(object.body, {
      headers: { 'Content-Type': getContentType(object), ...headers },
    })
  })

/** Authenticated asset management routes */
export const storageRoutes = new Hono<{ Bindings: StorageEnv } & StudioAuthContext>()
  .use('/*', studioAuthMiddleware)

  .post('/assets/upload', async (c) => {
    const formData = await c.req.formData()
    const file = formData.get('file')
    const game = formData.get('game')
    const type = formData.get('type')
    const name = formData.get('name')
    const extension = formData.get('ext')

    if (
      !(file instanceof File) ||
      typeof game !== 'string' ||
      typeof type !== 'string' ||
      typeof name !== 'string' ||
      typeof extension !== 'string'
    ) {
      return c.json({ error: 'Missing required fields: file, game, type, name, ext' }, 400)
    }
    const denied = forbidUnlessGameAccess(c, game)
    if (denied) return denied

    const data = await file.arrayBuffer()
    const uid = c.get('uid')

    const result = await uploadAsset(c.env.STUDIO_ASSETS, {
      game,
      type,
      name,
      data,
      contentType: file.type || 'application/octet-stream',
      ext: extension,
      createdBy: uid,
    })

    return c.json(result, 201)
  })

  // Bucket-wide usage report: real object count + bytes, split by kind (versioned history vs
  // duplicated `latest` copies vs meta), by game, and the largest assets. Authoritative ground
  // truth for "why is R2 storage so large", read straight from R2 list() rather than analytics.
  // NB: path avoids `/assets/*` so the public download catch-all doesn't intercept it.
  .get('/storage/usage', requireStudioAdmin, async (c) => {
    const objects: R2ObjectSummary[] = []
    let cursor: string | undefined
    do {
      const page = await retryTransientR2Op(
        () =>
          c.env.STUDIO_ASSETS.list({ limit: 1000, ...(cursor === undefined ? {} : { cursor }) }),
        { label: 'list assets' },
      )
      for (const object of page.objects) {
        objects.push({ key: object.key, size: object.size })
      }
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)

    return c.json(summariseBucketUsage(objects))
  })

  .get('/assets/:game/:type/:name/versions', async (c) => {
    const { game, type, name } = c.req.param()
    const denied = forbidUnlessGameAccess(c, game)
    if (denied) return denied
    const meta = await listVersions(c.env.STUDIO_ASSETS, game, type, name)

    if (!meta) {
      return c.json({ error: 'Asset not found' }, 404)
    }

    return c.json(meta)
  })

  .put('/assets/:game/:type/:name/rollback', async (c) => {
    const { game, type, name } = c.req.param()
    const denied = forbidUnlessGameAccess(c, game)
    if (denied) return denied
    const decoded = await decodedBody(c.req, rollbackBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value

    if (!body.version || !body.ext) {
      return c.json({ error: 'Missing required fields: version, ext' }, 400)
    }

    const meta = await getAssetMeta(c.env.STUDIO_ASSETS, game, type, name)
    if (!meta) {
      return c.json({ error: 'Asset not found' }, 404)
    }

    const targetVersion = meta.versions.find((v) => v.version === body.version)
    if (!targetVersion) {
      return c.json({ error: `Version ${body.version} not found` }, 404)
    }

    const restored = await rollbackLatest(
      c.env.STUDIO_ASSETS,
      { game, type, name, ext: body.ext },
      body.version,
    )
    if (!restored) {
      return c.json({ error: `Version ${body.version} object not found in R2` }, 404)
    }
    const latestKey = buildLatestKey(game, type, name, body.ext)
    return c.json({ rolledBackTo: body.version, latestKey })
  })
