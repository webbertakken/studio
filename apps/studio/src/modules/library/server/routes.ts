// The Library's routes (public-api.md, Library): a page of the team's finished assets, and each one's file and face.
import { type Context, Hono } from 'hono'
import type { StudioAuthContext, StudioAuthEnv } from '../../../server/auth'
import { refuse } from '../../../server/errors'
import { retryTransientR2Op } from '../../../server/storage/retryTransientR2Op'
import { SANDBOX_HEADERS, SVG_CONTENT_TYPE } from '../../../server/storage/sandboxHeaders'
import { serveObject } from '../../../server/storage/serveObject'
import { moduleApi } from '../../../shared/apiPaths'
import {
  LIBRARY_KINDS,
  LIBRARY_PAGE_SIZE,
  POSTER_MAX_BYTES,
  type LibraryItem,
  type LibraryPage,
  takesPoster,
} from '../../../shared/library'
import type { LibraryBurstPage } from '../../../shared/libraryBursts'
import { telemetry } from '../../../shared/telemetry'
import { readBursts } from './burstPage'
import {
  Cursor,
  type IndexedItem,
  isLibraryKind,
  type LibraryIndex,
  type LibraryQuery,
  type StoredFile,
} from './libraryIndex'
import { Posters } from './posters'

export type LibraryApp = {
  Bindings: StudioAuthEnv & { STUDIO_DB: D1Database; STUDIO_ASSETS: R2Bucket }
  Variables: StudioAuthContext['Variables'] & { libraryIndex: LibraryIndex }
}

const MOST_PER_PAGE = 200
const ITEMS = `${moduleApi('library')}/items`

/** A finished asset's file changes only when its run is made again; a day keeps tiles from asking twice. */
const cacheHeaders = () => ({ 'Cache-Control': 'private, max-age=86400' })

const limitOf = (text: string | undefined): number => {
  if (text === undefined) return LIBRARY_PAGE_SIZE
  const limit = Number(text)
  return Number.isInteger(limit) && limit >= 1 && limit <= MOST_PER_PAGE
    ? limit
    : refuse(400, 'bad_request', `limit is a whole number from 1 to ${MOST_PER_PAGE}`)
}

/** The key that holds a stored file's bytes: the key itself, or the asset's `latest.*`. */
const keyOf = async (bucket: R2Bucket, file: StoredFile): Promise<string | null> => {
  if (!file.latest) return file.key
  const listed = await retryTransientR2Op(() => bucket.list({ prefix: `${file.key}/latest.` }), {
    label: `list ${file.key}`,
  })
  return listed.objects[0]?.key ?? null
}

const KIND_WORDS = {
  picture: 'picture',
  drawing: 'drawing',
  model: 'model',
  song: 'song',
  sound: 'sound',
} as const

/** What a downloaded file is called: its words as a slug, else its kind, with its key's extension. */
export const fileNameOf = (item: IndexedItem['item'], key: string): string => {
  const slug = (item.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  const dot = key.lastIndexOf('.')
  const extension = dot > key.lastIndexOf('/') ? key.slice(dot) : ''
  return `${slug || KIND_WORDS[item.kind]}${extension}`
}

const serveStored = async (
  bucket: R2Bucket,
  item: IndexedItem['item'],
  file: StoredFile,
  range: string | null,
): Promise<Response | null> => {
  const key = await keyOf(bucket, file)
  if (!key) {
    telemetry.incident('library', 'an asset’s file is missing from storage', {
      id: item.id,
      key: file.key,
    })
    return null
  }
  const served = await serveObject(bucket, key, range, cacheHeaders)
  if (!served) {
    telemetry.incident('library', 'an asset’s file is missing from storage', { id: item.id, key })
    return null
  }
  for (const [name, value] of Object.entries(SANDBOX_HEADERS)) served.headers.set(name, value)
  if (item.kind === 'drawing' && served.ok) served.headers.set('Content-Type', SVG_CONTENT_TYPE)
  served.headers.set('Content-Disposition', `inline; filename="${fileNameOf(item, key)}"`)
  return served
}

/** The face `c`’s caller may see: a picture its maker put in is for that member and their agents only. */
const faceFor = (c: Context<LibraryApp>, { item, face, faceOf }: IndexedItem) =>
  faceOf === 'source' && (c.get('app') !== null || c.get('uid') !== item.maker?.id) ? null : face

/** Where a face is served: a kept picture at an address of its own, so no browser goes on showing what it replaced. */
const facePathOf = ({ item, faceOf }: IndexedItem): string =>
  `${ITEMS}/${item.id}/face${faceOf === 'poster' ? '?v=poster' : ''}`

/** An item as the API answers it to `c`’s caller: where its file and face are served. */
const answerFor = (c: Context<LibraryApp>, found: IndexedItem): LibraryItem => ({
  ...found.item,
  file: `${ITEMS}/${found.item.id}/file`,
  face: faceFor(c, found) ? facePathOf(found) : null,
})

/** What a listing asks for: `kind`, `maker` (a member's id, or `me`), `words`, `cursor` and `limit`. */
const queryOf = (c: Context<LibraryApp>): LibraryQuery => {
  const kind = c.req.query('kind')
  if (kind !== undefined && !isLibraryKind(kind))
    return refuse(400, 'bad_request', `kind is one of ${LIBRARY_KINDS.join(', ')}`)
  const cursor = c.req.query('cursor')
  const after = cursor === undefined ? null : Cursor.decode(cursor)
  if (cursor !== undefined && after === null)
    return refuse(400, 'bad_request', 'cursor is the next of an earlier page')
  const maker = c.req.query('maker') ?? null
  return {
    kind: kind ?? null,
    maker: maker === 'me' ? c.get('uid') : maker,
    words: c.req.query('words') ?? '',
    after,
    limit: limitOf(c.req.query('limit')),
  }
}

export const libraryRoutes = new Hono<LibraryApp>()
  .get('/bursts', async (c) => {
    const page = await readBursts(c.get('libraryIndex'), queryOf(c), (found) => answerFor(c, found))
    return c.json({
      bursts: page.bursts,
      next: page.next ? Cursor.encode(page.next) : null,
    } satisfies LibraryBurstPage)
  })

  .get('/items', async (c) => {
    const page = await c.get('libraryIndex').page(queryOf(c))
    return c.json({
      items: page.items.map((found) => answerFor(c, found)),
      next: page.next ? Cursor.encode(page.next) : null,
    } satisfies LibraryPage)
  })

  .get('/items/:id', async (c) => {
    const found = await c.get('libraryIndex').find(c.req.param('id'))
    return found ? c.json(answerFor(c, found)) : refuse(404, 'not_found', 'No such asset')
  })

  // The picture kept of an asset, made by the browser that shows it (a 3D model as drawn, a picture made small): the
  // first is kept.
  .put('/items/:id/poster', async (c) => {
    const id = c.req.param('id')
    const found = await c.get('libraryIndex').find(id)
    if (!found) return refuse(404, 'not_found', 'No such asset')
    if (!takesPoster(found.item.kind))
      return refuse(400, 'bad_request', 'Only a 3D model or a picture takes one')
    if (!found.item.wantsPoster) return refuse(409, 'refused', 'The asset has its picture')
    if (Number(c.req.header('content-length') ?? 0) > POSTER_MAX_BYTES)
      return refuse(413, 'bad_request', `the picture is over ${POSTER_MAX_BYTES} bytes`)
    const poster = Posters.read(new Uint8Array(await c.req.arrayBuffer()))
    if ('reason' in poster) return refuse(poster.status, 'bad_request', poster.reason)
    const by = { uid: c.get('uid'), at: new Date().toISOString() }
    const kept = await Posters.keep(c.env, found.item.asset, poster, by)
    if (!kept) return refuse(409, 'refused', 'The asset has its picture')
    telemetry.trace('library', 'the picture of an asset was kept', {
      id,
      kind: found.item.kind,
      bytes: poster.bytes.byteLength,
      ...poster.size,
    })
    const pictured = await c.get('libraryIndex').find(id)
    return pictured
      ? c.json(answerFor(c, pictured), 201)
      : refuse(404, 'not_found', 'No such asset')
  })

  .get('/items/:id/:part{file|face}', async (c) => {
    const found = await c.get('libraryIndex').find(c.req.param('id'))
    const stored = found && (c.req.param('part') === 'file' ? found.file : faceFor(c, found))
    if (!found || !stored) return refuse(404, 'not_found', 'No such asset')
    const served = await serveStored(
      c.env.STUDIO_ASSETS,
      found.item,
      stored,
      c.req.header('range') ?? null,
    )
    return served ?? refuse(404, 'not_found', 'The asset’s file is missing from storage')
  })
