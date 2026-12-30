import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import { MAX_QUEUED_PICTURES } from '../../../shared/brainstorm/limits'
import { aPlayerUid, decodeValue } from '../../../shared/kernel/testing'
import { BrainstormAnswer } from '../../../shared/types/brainstorm'
import { installTelemetrySink } from '../../../test/telemetrySink'
import type { WordsWriter } from '../../words/server/askWords'
import { partRoutes } from './parts'
import { pictureJobOf, pictureRoutes } from './pictures'
import { BrainstormRepository } from './repository'
import { brainstormRoutes } from './routes'
import type { StoredPicture } from './rows'
import type { BrainstormApp } from './types'

/** brainstorming.md, Pictures and Expanding a query; blueprint A5 and A6. */

const WEBBER = aPlayerUid('webber')
const OTHER = aPlayerUid('other')

let database: TestDatabase
let repository: BrainstormRepository
let ids: number
let objects: Map<string, Uint8Array>
let writer: WordsWriter | null
let sink: ReturnType<typeof installTelemetrySink>

const makeApp = (uid = WEBBER) =>
  new Hono<BrainstormApp>()
    .use('/*', async (c, next) => {
      c.set('brainstormRepository', repository)
      c.set('wordsWriter', writer)
      c.set('now', () => new Date(Date.parse('2026-11-14T12:00:00.000Z') + ids * 1000))
      c.set('newId', () => `id-${String((ids += 1)).padStart(4, '0')}`)
      c.set('background', () => undefined)
      c.set('uid', uid)
      c.set('app', null)
      c.set('actor', { kind: 'person', uid, label: 'Operator', tokenId: null })
      c.set('role', 'member')
      await next()
    })
    .route('/', brainstormRoutes)
    .route('/', partRoutes)
    .route('/', pictureRoutes)

const env = () => ({
  MODE: 'production',
  STUDIO_DB: database,
  WORKER_CONNECTIONS: {
    get: () => ({ fetch: async () => new Response('{}') }),
    idFromName: () => 'do',
  },
  STUDIO_ASSETS: {
    list: async ({ prefix }: { prefix: string }) => ({
      objects: [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
    }),
    get: async (key: string) => {
      const bytes = objects.get(key)
      return bytes === undefined
        ? null
        : { body: bytes, httpMetadata: { contentType: 'image/webp' } }
    },
    delete: async () => undefined,
  },
})

const send = (app: ReturnType<typeof makeApp>, method: string, path: string, body?: unknown) =>
  app.request(
    path,
    body === undefined
      ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env(),
  )

const picture = (over: Partial<StoredPicture> & Pick<StoredPicture, 'id'>): StoredPicture => ({
  brainstormId: 'b',
  uid: WEBBER,
  queryId: 'q',
  slot: 'wide',
  position: 0,
  direction: 'Market stalls',
  prompt: 'A street market',
  fullPrompt: 'A street market. Flat vector illustration',
  modelId: 'flux2-klein-4b',
  seed: 7,
  createdAt: '2026-11-14T12:00:00.000Z',
  ...over,
})

const jobOf = async (id: string) =>
  database
    .prepare('SELECT status, lastError, task FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ status: string; lastError: string | null; task: string }>()

/** A brainstorm with one picture whose job is in `status`. */
const withPicture = async (status: string, lastError: string | null = null) => {
  const app = makeApp()
  const { id, rootQueryId } = decodeValue(
    BrainstormAnswer.brainstorm,
    await (await send(app, 'POST', '/brainstorms', { query: 'A high street' })).json(),
  ).brainstorm
  const stored = picture({ id: 'p1', brainstormId: id, queryId: rootQueryId })
  await repository.pictures.insertPictures([stored])
  await database
    .prepare(
      "INSERT INTO graphicsJobs (id, gameId, status, lastError, maker) VALUES ('p1', 'brainstorm', ?, ?, ?)",
    )
    .bind(status, lastError, `member:${WEBBER}`)
    .run()
  return { app, brainstormId: id, rootQueryId }
}

beforeEach(async () => {
  database = migratedTestDatabase()
  await database.prepare('UPDATE studioModels SET enabled = 0').run()
  await database
    .prepare(
      "INSERT INTO studioModels (id, displayName, kind, engine) VALUES ('flux2-klein-4b', 'FLUX.2 klein 4B', 'image', 'sd-cpp') ON CONFLICT (id) DO UPDATE SET enabled = 1",
    )
    .run()
  repository = new BrainstormRepository(database)
  ids = 0
  objects = new Map()
  writer = null
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('pictureJobOf', () => {
  it('makes a 512 by 512 WebP image job under the game id brainstorm (blueprint A6)', () => {
    expect(pictureJobOf(picture({ id: 'p1' }))).toEqual({
      jobId: 'p1',
      gameId: 'brainstorm',
      model: 'flux2-klein-4b',
      prompt: 'A street market. Flat vector illustration',
      task: {
        kind: 'image',
        prompt: 'A street market. Flat vector illustration',
        width: 512,
        height: 512,
        seed: 7,
        ext: 'webp',
      },
    })
  })
})

describe('Make picture', () => {
  it('queues a superseded picture again with a fresh seed (brainstorming.md, Pictures: Retry)', async () => {
    const { app } = await withPicture('failed', 'Superseded')
    const response = await send(app, 'POST', '/pictures/p1/retry')
    const { picture: retried } = decodeValue(BrainstormAnswer.picture, await response.json())
    expect(retried.state).toBe('queued')
    const job = await jobOf('p1')
    expect([job?.status, job?.lastError]).toEqual(['queued', null])
    const seed = (await repository.pictures.getPicture(WEBBER, 'p1'))?.seed
    expect(job?.task).toContain(`"seed":${seed}`)
    sink.expectTelemetry({ message: 'picture retried' })
  })

  it('queues a failed picture again, and leaves a running one alone', async () => {
    const { app } = await withPicture('failed', 'out of memory')
    expect(
      decodeValue(
        BrainstormAnswer.picture,
        await (await send(app, 'POST', '/pictures/p1/retry')).json(),
      ).picture.state,
    ).toBe('queued')
    await database.prepare("UPDATE graphicsJobs SET status = 'claimed'").run()
    const running = await send(app, 'POST', '/pictures/p1/retry')
    expect(decodeValue(BrainstormAnswer.picture, await running.json()).picture.state).toBe(
      'running',
    )
  })

  it('refuses past the operator’s queued pictures', async () => {
    const { app, brainstormId } = await withPicture('failed', 'Superseded')
    await repository.pictures.insertPictures(
      Array.from({ length: MAX_QUEUED_PICTURES }, (_, index) =>
        picture({ id: `busy-${index}`, brainstormId }),
      ),
    )
    for (let index = 0; index < MAX_QUEUED_PICTURES; index += 1)
      await database
        .prepare("INSERT INTO graphicsJobs (id, gameId, status) VALUES (?, 'brainstorm', 'queued')")
        .bind(`busy-${index}`)
        .run()
    expect(await (await send(app, 'POST', '/pictures/p1/retry')).json()).toMatchObject({
      code: 'pictureLimit',
    })
  })

  it('answers 404 for another operator’s picture', async () => {
    await withPicture('failed', 'Superseded')
    expect((await send(makeApp(OTHER), 'POST', '/pictures/p1/retry')).status).toBe(404)
  })
})

describe('the picture file', () => {
  it('serves a picture to its owner only, privately cached (brainstorming.md, Pictures: Storage)', async () => {
    const { app } = await withPicture('done')
    objects.set('brainstorm/image/p1/latest.webp', new Uint8Array([1, 2, 3]))
    const response = await send(app, 'GET', '/pictures/p1/image')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect((await send(makeApp(OTHER), 'GET', '/pictures/p1/image')).status).toBe(404)
  })

  it('answers 404 while the picture has no file', async () => {
    const { app } = await withPicture('queued')
    expect((await send(app, 'GET', '/pictures/p1/image')).status).toBe(404)
  })
})

describe('superseding', () => {
  it('sets aside queued pictures of the query the operator left, keeps the new base query’s', async () => {
    const { app, brainstormId, rootQueryId } = await withPicture('queued')
    const typed = decodeValue(
      BrainstormAnswer.query,
      await (
        await send(app, 'POST', `/brainstorms/${brainstormId}/queries`, {
          parentId: rootQueryId,
          text: 'Elsewhere',
        })
      ).json(),
    ).query
    expect(
      await (
        await send(app, 'POST', `/brainstorms/${brainstormId}/focus`, { queryId: typed.id })
      ).json(),
    ).toEqual({ superseded: 1 })
    expect((await jobOf('p1'))?.lastError).toBe('Superseded')
    expect(
      await (
        await send(app, 'POST', `/brainstorms/${brainstormId}/focus`, { queryId: rootQueryId })
      ).json(),
    ).toEqual({ superseded: 0 })
  })
})

describe('idea pictures past the limit', () => {
  it('keeps the ideas and leaves their pictures unqueued, with Make picture (blueprint A5)', async () => {
    const write = vi.fn<WordsWriter['write']>()
    const answer = (value: unknown) => ({ ok: true as const, value: JSON.stringify(value) })
    write.mockResolvedValueOnce(
      answer({
        directions: ['broaden', 'stepBack', 'deepen', 'deepen'].map((kind) => ({
          kind,
          title: 'T',
          query: 'Q?',
        })),
      }),
    )
    write.mockResolvedValueOnce(
      answer({
        ideas: [0, 1, 2].map((index) => ({
          title: `Idea ${index}`,
          body: 'B.',
          picture: 'A stall',
        })),
      }),
    )
    writer = { write }
    const { app, brainstormId, rootQueryId } = await withPicture('queued')
    await repository.pictures.insertPictures(
      Array.from({ length: MAX_QUEUED_PICTURES - 2 }, (_, index) =>
        picture({ id: `busy-${index}`, brainstormId }),
      ),
    )
    for (let index = 0; index < MAX_QUEUED_PICTURES - 2; index += 1)
      await database
        .prepare("INSERT INTO graphicsJobs (id, gameId, status) VALUES (?, 'brainstorm', 'queued')")
        .bind(`busy-${index}`)
        .run()
    const { directions } = decodeValue(
      BrainstormAnswer.directions,
      await (await send(app, 'POST', `/queries/${rootQueryId}/directions`)).json(),
    )
    const { ideas } = decodeValue(
      BrainstormAnswer.ideas,
      await (await send(app, 'POST', `/queries/${directions[0]!.id}/ideas`)).json(),
    )
    expect(ideas.map((idea) => [idea.picture?.state, idea.picture?.error])).toEqual([
      ['failed', 'never queued'],
      ['failed', 'never queued'],
      ['failed', 'never queued'],
    ])
  })
})
