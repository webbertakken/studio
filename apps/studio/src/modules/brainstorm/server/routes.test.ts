import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import type { StudioActor } from '../../../shared/agentAccess'
import { MAX_BRAINSTORMS, MAX_QUERIES } from '../../../shared/brainstorm/limits'
import { twoDigits } from '../../../shared/kernel'
import { aPlayerUid, decodeValue } from '../../../shared/kernel/testing'
import { BrainstormAnswer } from '../../../shared/types/brainstorm'
import { installTelemetrySink } from '../../../test/telemetrySink'
import { BrainstormRepository } from './repository'
import { brainstormRoutes } from './routes'
import type { BrainstormApp } from './types'
import { recordWordCall } from './wordCall.fixture'

const WEBBER = aPlayerUid('webber')
const OTHER = aPlayerUid('other')
const actorOf = (uid: typeof WEBBER): StudioActor => ({
  kind: 'person',
  uid,
  label: 'Operator',
  tokenId: null,
})

let database: TestDatabase
let repository: BrainstormRepository
let ids: number
let background: Promise<unknown>[]
let deleted: string[]
let sink: ReturnType<typeof installTelemetrySink>

/** A creator of one game: Brainstorming needs the studio role only (brainstorming.md, Access). */
const makeApp = (uid = WEBBER) =>
  new Hono<BrainstormApp>()
    .use('/*', async (c, next) => {
      c.set('brainstormRepository', repository)
      c.set('now', () => new Date(`2026-11-14T12:00:${twoDigits(ids)}.000Z`))
      c.set('newId', () => `id-${(ids += 1)}`)
      c.set('background', (task) => background.push(task))
      c.set('uid', uid)
      c.set('app', null)
      c.set('actor', actorOf(uid))
      c.set('role', 'member')
      await next()
    })
    .route('/', brainstormRoutes)

const env = () => ({
  STUDIO_ASSETS: {
    delete: async (keys: string[]) => {
      deleted.push(...keys)
    },
  },
})

type App = ReturnType<typeof makeApp>

const send = (app: App, method: string, path: string, body?: unknown) =>
  app.request(
    path,
    body === undefined
      ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env(),
  )

const start = async (
  app: App,
  query = 'How can a small town make its high street lively again?',
) => {
  const response = await send(app, 'POST', '/brainstorms', { query })
  expect(response.status).toBe(201)
  return decodeValue(BrainstormAnswer.brainstorm, await response.json()).brainstorm
}

const enableModel = async (id: string, displayName: string) => {
  await database
    .prepare(
      "INSERT INTO studioModels (id, displayName, kind, engine) VALUES (?, ?, 'image', 'sd-cpp') ON CONFLICT (id) DO UPDATE SET displayName = excluded.displayName, enabled = 1",
    )
    .bind(id, displayName)
    .run()
}

/** The migrations seed some picture models; each test enables the ones it means. */
const disableModels = async () => {
  await database.prepare('UPDATE studioModels SET enabled = 0').run()
}

beforeEach(async () => {
  database = migratedTestDatabase()
  await disableModels()
  repository = new BrainstormRepository(database)
  ids = 0
  background = []
  deleted = []
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('brainstorms', () => {
  it('starts a brainstorm with its root query as the base query (brainstorming.md, Vocabulary)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    expect(brainstorm).toMatchObject({
      title: 'How can a small town make its high street lively again?',
      pictureStyle: 'illustration',
      pictureModelId: null,
      queryCount: 1,
      pins: [],
      saved: [],
    })
    expect(brainstorm.focusQueryId).toBe(brainstorm.rootQueryId)
    const list = decodeValue(
      BrainstormAnswer.summaries,
      await (await send(app, 'GET', '/brainstorms')).json(),
    )
    expect(list.brainstorms.map((each) => each.id)).toEqual([brainstorm.id])
  })

  it('cuts a long query to a title at a word', async () => {
    const brainstorm = await start(makeApp(), `${'word '.repeat(30)}end`)
    expect(brainstorm.title.length).toBeLessThanOrEqual(60)
    expect(brainstorm.title.endsWith('…')).toBe(true)
  })

  it.each([['ab'], ['x'.repeat(501)], [42], [undefined]])(
    'refuses a query of %j as invalidQuery (brainstorming.md, Access and limits)',
    async (query) => {
      const response = await send(makeApp(), 'POST', '/brainstorms', { query })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'invalidQuery' })
      sink.expectTelemetry({ scope: 'brainstorm', message: 'refused', channel: 'trace' })
    },
  )

  it('refuses an unknown style or a model it does not offer', async () => {
    const app = makeApp()
    const style = await send(app, 'POST', '/brainstorms', { query: 'abc', pictureStyle: 'oil' })
    expect(style.status).toBe(400)
    const model = await send(app, 'POST', '/brainstorms', { query: 'abc', pictureModelId: 'sdxl' })
    expect(await model.json()).toMatchObject({ code: 'invalidQuery' })
  })

  it('refuses a brainstorm past the operator’s limit with brainstormLimit (409)', async () => {
    const app = makeApp()
    for (let index = 0; index < MAX_BRAINSTORMS; index += 1)
      await repository.createBrainstorm(
        {
          id: `b${index}`,
          uid: WEBBER,
          title: 't',
          rootQueryId: `q${index}`,
          focusQueryId: `q${index}`,
          pictureStyle: 'illustration',
          pictureModelId: null,
          galleryAngles: 16,
          createdAt: 'x',
          updatedAt: 'x',
        },
        {
          id: `q${index}`,
          brainstormId: `b${index}`,
          uid: WEBBER,
          parentId: null,
          kind: 'root',
          title: 't',
          text: 'text',
          setIndex: 0,
          position: 0,
          createdAt: 'x',
        },
      )
    const response = await send(app, 'POST', '/brainstorms', { query: 'one more' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'brainstormLimit' })
  })

  it('changes the style and the model, keeping the choice per brainstorm', async () => {
    await enableModel('flux2-klein-4b', 'FLUX.2 klein 4B')
    await enableModel('z-image-turbo-q4_k_m.gguf', 'Z-Image Turbo')
    const app = makeApp()
    const brainstorm = await start(app)
    const response = await send(app, 'PATCH', `/brainstorms/${brainstorm.id}`, {
      pictureStyle: 'sketch',
      pictureModelId: 'z-image-turbo-q4_k_m.gguf',
    })
    expect(
      decodeValue(BrainstormAnswer.brainstorm, await response.json()).brainstorm,
    ).toMatchObject({ pictureStyle: 'sketch', pictureModelId: 'z-image-turbo-q4_k_m.gguf' })
    const bad = await send(app, 'PATCH', `/brainstorms/${brainstorm.id}`, { pictureStyle: 'oil' })
    expect(bad.status).toBe(400)
  })

  it('answers 404 for another operator’s brainstorm on every route (brainstorming.md, Access)', async () => {
    const brainstorm = await start(makeApp())
    const other = makeApp(OTHER)
    const id = brainstorm.id
    const root = brainstorm.rootQueryId
    const calls: [string, string, unknown?][] = [
      ['GET', `/brainstorms/${id}`],
      ['PATCH', `/brainstorms/${id}`, { pictureStyle: 'photo' }],
      ['DELETE', `/brainstorms/${id}`],
      ['POST', `/brainstorms/${id}/focus`, { queryId: root }],
      ['POST', `/brainstorms/${id}/queries`, { parentId: root, text: 'mine now' }],
      ['GET', `/queries/${root}`],
      ['GET', `/queries/${root}/pictures`],
      ['POST', `/brainstorms/${id}/pins`, { queryId: root, view: 'map' }],
      ['POST', `/brainstorms/${id}/saved`, { kind: 'idea', refId: 'x' }],
    ]
    for (const [method, path, body] of calls) {
      const response = await send(other, method, path, body)
      expect([path, response.status]).toEqual([path, 404])
    }
    expect((await send(makeApp(), 'GET', `/brainstorms/${id}`)).status).toBe(200)
  })

  it('deletes a brainstorm and its pictures’ R2 objects (brainstorming.md, Pictures)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    await repository.pictures.insertPictures([
      {
        id: 'p1',
        brainstormId: brainstorm.id,
        uid: WEBBER,
        queryId: brainstorm.rootQueryId,
        slot: 'wide',
        position: 0,
        direction: 'd',
        prompt: 'p',
        fullPrompt: 'p',
        modelId: 'm',
        seed: 1,
        createdAt: 'x',
      },
    ])
    const response = await send(app, 'DELETE', `/brainstorms/${brainstorm.id}`)
    expect(await response.json()).toEqual({ ok: true })
    await Promise.all(background)
    expect(deleted).toEqual(['brainstorm/image/p1/latest.webp'])
    expect((await send(app, 'GET', `/brainstorms/${brainstorm.id}`)).status).toBe(404)
    sink.expectTelemetry({ message: 'brainstorm deleted' })
  })
})

describe('queries', () => {
  it('adds a typed query under a query and reads it as a base query (brainstorming.md, Map view)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/queries`, {
      parentId: brainstorm.rootQueryId,
      text: '  What do the shops want?  ',
    })
    expect(response.status).toBe(201)
    const { query } = decodeValue(BrainstormAnswer.query, await response.json())
    expect(query).toMatchObject({
      kind: 'typed',
      text: 'What do the shops want?',
      parentId: brainstorm.rootQueryId,
    })
    const view = decodeValue(
      BrainstormAnswer.view,
      await (await send(app, 'GET', `/queries/${query.id}`)).json(),
    ).view
    expect(view.trail.map((step) => step.id)).toEqual([brainstorm.rootQueryId, query.id])
    const root = decodeValue(
      BrainstormAnswer.view,
      await (await send(app, 'GET', `/queries/${brainstorm.rootQueryId}`)).json(),
    ).view
    expect(root.typed.map((typed) => typed.id)).toEqual([query.id])
  })

  it('refuses a typed query past the brainstorm’s limit with queryLimit (409)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    await repository.insertQueries(
      Array.from({ length: MAX_QUERIES - 1 }, (_, index) => ({
        id: `t${index}`,
        brainstormId: brainstorm.id,
        uid: WEBBER,
        parentId: brainstorm.rootQueryId,
        kind: 'typed' as const,
        title: 't',
        text: 'text',
        setIndex: 0,
        position: index,
        createdAt: 'x',
      })),
    )
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/queries`, {
      parentId: brainstorm.rootQueryId,
      text: 'one too many',
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'queryLimit' })
  })

  it('refuses a typed query that is too short', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/queries`, {
      parentId: brainstorm.rootQueryId,
      text: 'no',
    })
    expect(await response.json()).toMatchObject({ code: 'invalidQuery' })
  })

  it('focuses a query and sets aside queued pictures of other queries (brainstorming.md, Expanding)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    await repository.pictures.insertPictures([
      {
        id: 'p1',
        brainstormId: brainstorm.id,
        uid: WEBBER,
        queryId: brainstorm.rootQueryId,
        slot: 'wide',
        position: 0,
        direction: 'd',
        prompt: 'p',
        fullPrompt: 'p',
        modelId: 'm',
        seed: 1,
        createdAt: 'x',
      },
    ])
    await database
      .prepare(
        "INSERT INTO graphicsJobs (id, gameId, status) VALUES ('p1', 'brainstorm', 'queued')",
      )
      .run()
    const typed = decodeValue(
      BrainstormAnswer.query,
      await (
        await send(app, 'POST', `/brainstorms/${brainstorm.id}/queries`, {
          parentId: brainstorm.rootQueryId,
          text: 'Elsewhere',
        })
      ).json(),
    ).query
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/focus`, {
      queryId: typed.id,
    })
    expect(await response.json()).toEqual({ superseded: 1 })
    const detail = decodeValue(
      BrainstormAnswer.brainstorm,
      await (await send(app, 'GET', `/brainstorms/${brainstorm.id}`)).json(),
    ).brainstorm
    expect(detail.focusQueryId).toBe(typed.id)
    sink.expectTelemetry({ message: 'pictures superseded', fieldsContaining: { count: 1 } })
  })
})

describe('pins and saved resources', () => {
  it('pins a view and removes the pin (brainstorming.md, Pins)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/pins`, {
      queryId: brainstorm.rootQueryId,
      view: 'list',
    })
    const { pin } = decodeValue(BrainstormAnswer.pin, await response.json())
    expect(pin).toMatchObject({ queryId: brainstorm.rootQueryId, view: 'list' })
    expect((await send(makeApp(OTHER), 'DELETE', `/pins/${pin.id}`)).status).toBe(404)
    expect(await (await send(app, 'DELETE', `/pins/${pin.id}`)).json()).toEqual({ ok: true })
  })

  it('refuses a pin of an unknown view', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/pins`, {
      queryId: brainstorm.rootQueryId,
      view: 'grid',
    })
    expect(await response.json()).toMatchObject({ code: 'invalidQuery' })
  })

  it('saves an idea of the brainstorm and removes it again (brainstorming.md, Saved resources)', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    await repository.ideas.insertIdeas(
      [
        {
          id: 'i1',
          brainstormId: brainstorm.id,
          uid: WEBBER,
          queryId: 'd1',
          position: 0,
          title: 'Pop-ups',
          body: 'Lend empty shops.',
          pictureId: null,
          createdAt: 'x',
        },
      ],
      [],
    )
    const response = await send(app, 'POST', `/brainstorms/${brainstorm.id}/saved`, {
      kind: 'idea',
      refId: 'i1',
    })
    const { saved } = decodeValue(BrainstormAnswer.saved, await response.json())
    expect(saved.kind === 'idea' && saved.idea.title).toBe('Pop-ups')
    expect(await (await send(app, 'DELETE', `/saved/${saved.id}`)).json()).toEqual({ ok: true })
    expect((await send(app, 'DELETE', `/saved/${saved.id}`)).status).toBe(404)
  })

  it('refuses an unknown kind and answers 404 for a picture it does not hold', async () => {
    const app = makeApp()
    const brainstorm = await start(app)
    const kind = await send(app, 'POST', `/brainstorms/${brainstorm.id}/saved`, {
      kind: 'video',
      refId: 'x',
    })
    expect(await kind.json()).toMatchObject({ code: 'invalidQuery' })
    const missing = await send(app, 'POST', `/brainstorms/${brainstorm.id}/saved`, {
      kind: 'picture',
      refId: 'nope',
    })
    expect(missing.status).toBe(404)
  })
})

describe('models and budget', () => {
  it('lists the enabled picture models with the default first in line (blueprint A11)', async () => {
    await enableModel('z-image-turbo-q4_k_m.gguf', 'Z-Image Turbo')
    const none = decodeValue(
      BrainstormAnswer.models,
      await (await send(makeApp(), 'GET', '/models')).json(),
    )
    expect(none.defaultModelId).toBe('z-image-turbo-q4_k_m.gguf')
    await enableModel('flux2-klein-4b', 'FLUX.2 klein 4B')
    const both = decodeValue(
      BrainstormAnswer.models,
      await (await send(makeApp(), 'GET', '/models')).json(),
    )
    expect(both.models.map((model) => model.id)).toEqual([
      'flux2-klein-4b',
      'z-image-turbo-q4_k_m.gguf',
    ])
    expect(both.defaultModelId).toBe('flux2-klein-4b')
  })

  it('answers no models and no default when none is enabled', async () => {
    expect(await (await send(makeApp(), 'GET', '/models')).json()).toEqual({
      models: [],
      defaultModelId: null,
    })
  })

  it('answers the day’s spent neurons against the budget (brainstorming.md, Words: Budget)', async () => {
    await recordWordCall(repository.wordCalls, {
      id: 'w',
      uid: OTHER,
      day: '2026-11-14',
      call: 'directions',
      model: 'm',
      ok: true,
      neurons: 47,
      promptTokens: 0,
      completionTokens: 0,
      ms: 1,
      createdAt: 'x',
    })
    expect(await (await send(makeApp(), 'GET', '/words/budget')).json()).toEqual({
      day: '2026-11-14',
      spentNeurons: 47,
      budgetNeurons: 9000,
    })
  })
})
