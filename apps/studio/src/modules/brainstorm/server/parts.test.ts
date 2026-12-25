import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { countingRounds, type CountedDatabase } from '../../../server/test/d1Rounds'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import { MAX_QUEUED_PICTURES } from '../../../shared/brainstorm/limits'
import { aPlayerUid, decodeValue } from '../../../shared/kernel/testing'
import { BrainstormAnswer } from '../../../shared/types/brainstorm'
import { installTelemetrySink } from '../../../test/telemetrySink'
import { partRoutes } from './parts'
import { BrainstormRepository } from './repository'
import { brainstormRoutes } from './routes'
import type { BrainstormApp } from './types'
import type { WordsModel } from './wordsModel'

/** brainstorming.md, Expanding a query and Words; blueprint A5. */

const WEBBER = aPlayerUid('webber')

const answer = (value: unknown) => ({ response: JSON.stringify(value), usage: { neurons: 4 } })
const DIRECTIONS = answer({
  directions: ['broaden', 'stepBack', 'deepen', 'deepen'].map((kind, index) => ({
    kind,
    title: `Direction ${index}`,
    query: `Where next ${index}?`,
  })),
})
const PICTURES = answer({
  pictures: Array.from({ length: 6 }, (_, index) => ({
    direction: `Way ${index}`,
    prompt: `A lantern square, number ${index}.`,
  })),
})
const IDEAS = answer({
  ideas: Array.from({ length: 3 }, (_, index) => ({
    title: `Idea ${index}`,
    body: 'It is a thing. It could work.',
    picture: `A bread stall at dawn ${index}`,
  })),
})
const UNREADABLE = { response: 'no json', usage: { neurons: 1 } }

let database: TestDatabase
let counted: CountedDatabase
let repository: BrainstormRepository
let ids: number
let model: { run: ReturnType<typeof vi.fn<WordsModel['run']>> } | null
let mode: string
let sink: ReturnType<typeof installTelemetrySink>
let background: Promise<unknown>[]
let deleted: string[]

const makeApp = () =>
  new Hono<BrainstormApp>()
    .use('/*', async (c, next) => {
      c.set('brainstormRepository', repository)
      c.set('wordsModel', model)
      c.set('now', () => new Date(Date.parse('2026-11-14T12:00:00.000Z') + ids * 1000))
      c.set('newId', () => `id-${String((ids += 1)).padStart(4, '0')}`)
      c.set('background', (task) => background.push(task))
      c.set('uid', WEBBER)
      c.set('app', null)
      c.set('actor', { kind: 'person', uid: WEBBER, label: 'Webber', tokenId: null })
      c.set('role', 'member')
      await next()
    })
    .route('/', brainstormRoutes)
    .route('/', partRoutes)

const post = (app: ReturnType<typeof makeApp>, path: string, body: unknown = {}) =>
  app.request(
    path,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    envOf(),
  )

/** The Worker's bindings: the queue writes to the test database and pings a stand-in DO. */
const envOf = () => ({
  MODE: mode,
  STUDIO_DB: counted.database,
  WORKER_CONNECTIONS: {
    get: () => ({ fetch: async () => new Response('{}') }),
    idFromName: () => 'do',
  },
  STUDIO_ASSETS: {
    delete: async (keys: string[]) => {
      deleted.push(...keys)
    },
  },
})

const answering = (...answers: unknown[]) => {
  const run = vi.fn<WordsModel['run']>()
  for (const each of answers) run.mockImplementationOnce(async () => each)
  model = { run }
  return run
}

const start = async (app: ReturnType<typeof makeApp>) =>
  decodeValue(
    BrainstormAnswer.brainstorm,
    await (await post(app, '/brainstorms', { query: 'How can a high street live again?' })).json(),
  ).brainstorm

const enablePictureModel = async () => {
  await database
    .prepare(
      "INSERT INTO studioModels (id, displayName, kind, engine) VALUES ('flux2-klein-4b', 'FLUX.2 klein 4B', 'image', 'sd-cpp') ON CONFLICT (id) DO UPDATE SET enabled = 1",
    )
    .run()
}

beforeEach(async () => {
  database = migratedTestDatabase()
  await database.prepare('UPDATE studioModels SET enabled = 0').run()
  counted = countingRounds(database)
  repository = new BrainstormRepository(counted.database)
  ids = 0
  model = null
  mode = 'production'
  sink = installTelemetrySink()
  background = []
  deleted = []
})
afterEach(() => sink.uninstall())

describe('directions', () => {
  it('writes four directions once and answers them again from storage', async () => {
    const run = answering(DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const first = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    expect(first.state).toBe('done')
    expect(first.directions.map((each) => each.kind)).toEqual([
      'broaden',
      'stepBack',
      'deepen',
      'deepen',
    ])
    const again = await post(app, `/queries/${rootQueryId}/directions`)
    expect(decodeValue(BrainstormAnswer.directions, await again.json()).directions).toHaveLength(4)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('answers 202 while another request writes the part', async () => {
    answering(DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    await repository.claimPart(
      { uid: WEBBER, id: rootQueryId },
      'directions',
      'write',
      '2026-11-14T12:00:00.000Z',
      '2026-11-14T11:59:00.000Z',
    )
    const response = await post(app, `/queries/${rootQueryId}/directions`)
    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ state: 'writing', directions: [] })
  })

  it('fails the part with its code when the words do not read, and Retry writes it', async () => {
    answering(UNREADABLE, UNREADABLE, UNREADABLE, DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const failed = await post(app, `/queries/${rootQueryId}/directions`)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({ code: 'wordsUnreadable' })
    const view = decodeValue(
      BrainstormAnswer.view,
      await (await makeApp().request(`/queries/${rootQueryId}`, {}, envOf())).json(),
    ).view
    expect(view.query.parts.directions).toEqual({ state: 'failed', error: 'wordsUnreadable' })
    const retried = await post(app, `/queries/${rootQueryId}/directions`)
    expect(retried.status).toBe(200)
  })

  it('writes a further set with `more`, only once the first is done (brainstorming.md, More directions)', async () => {
    answering(DIRECTIONS, DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const early = await post(app, `/queries/${rootQueryId}/directions`, { more: true })
    expect(await early.json()).toMatchObject({ code: 'partNotReady' })
    await post(app, `/queries/${rootQueryId}/directions`)
    const more = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`, { more: true })).json(),
    )
    expect(more.directions.map((each) => each.setIndex)).toEqual([0, 0, 0, 0, 1, 1, 1, 1])
  })

  it('keeps the part done when `more` fails', async () => {
    answering(DIRECTIONS, UNREADABLE, UNREADABLE, UNREADABLE)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    await post(app, `/queries/${rootQueryId}/directions`)
    expect((await post(app, `/queries/${rootQueryId}/directions`, { more: true })).status).toBe(502)
    const query = await repository.getQuery(WEBBER, rootQueryId)
    expect([query?.directionsState, query?.directionsError]).toEqual(['done', 'wordsUnreadable'])
  })

  it('refuses a production studio without Workers AI, failing the part (brainstorming.md, Words)', async () => {
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const response = await post(app, `/queries/${rootQueryId}/directions`)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'wordsNotConfigured' })
  })

  it('writes fixed words in development, with no model', async () => {
    mode = 'development'
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const written = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    expect(written.directions[0]?.title.startsWith('Wider:')).toBe(true)
  })
})

describe('pictures', () => {
  it('writes six pictures of a lens with the style appended (brainstorming.md, Pictures)', async () => {
    await enablePictureModel()
    answering(PICTURES)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const written = decodeValue(
      BrainstormAnswer.pictures,
      await (await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'wide' })).json(),
    )
    expect(written.pictures.map((each) => [each.slot, each.position])).toEqual(
      Array.from({ length: 6 }, (_, index) => ['wide', index]),
    )
    const row = await repository.pictures.getPicture(WEBBER, written.pictures[0]!.id)
    expect(row?.fullPrompt).toBe(
      'A lantern square, number 0. Flat vector illustration, bold simple shapes, limited warm palette, soft even light, plain backdrop',
    )
    expect(row?.modelId).toBe('flux2-klein-4b')
    const job = await database
      .prepare('SELECT gameId, status, task FROM graphicsJobs WHERE id = ?')
      .bind(written.pictures[0]!.id)
      .first<{ gameId: string; status: string; task: string }>()
    expect(job?.gameId).toBe('brainstorm')
    expect(job?.status).toBe('queued')
    expect(JSON.parse(job?.task ?? '{}')).toMatchObject({
      kind: 'image',
      prompt: row?.fullPrompt,
      width: 512,
      height: 512,
      seed: row?.seed,
      ext: 'webp',
    })
    expect(written.pictures[0]?.state).toBe('queued')
    sink.expectTelemetry({
      message: 'pictures queued',
      fieldsContaining: { count: 6, slot: 'wide' },
    })
  })

  it('refuses an unknown lens, and a lens with no picture model enabled', async () => {
    answering(PICTURES)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    expect(
      await (await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'far' })).json(),
    ).toMatchObject({
      code: 'invalidQuery',
    })
    const none = await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'wide' })
    expect(none.status).toBe(409)
    expect(await none.json()).toMatchObject({ code: 'noPictureModel' })
  })

  it('refuses a lens past the operator’s queued pictures (brainstorming.md, Pictures: Limit)', async () => {
    await enablePictureModel()
    answering(PICTURES)
    const app = makeApp()
    const { id, rootQueryId } = await start(app)
    for (let index = 0; index < MAX_QUEUED_PICTURES - 5; index += 1) {
      await database
        .prepare(
          "INSERT INTO brainstormPictures (id, brainstormId, uid, queryId, slot, position, direction, prompt, fullPrompt, modelId, seed, createdAt) VALUES (?, ?, ?, 'x', 'idea', 0, 'd', 'p', 'p', 'm', 1, 'x')",
        )
        .bind(`busy-${index}`, id, WEBBER)
        .run()
      await database
        .prepare("INSERT INTO graphicsJobs (id, gameId, status) VALUES (?, 'brainstorm', 'queued')")
        .bind(`busy-${index}`)
        .run()
    }
    const response = await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'deep' })
    expect(await response.json()).toMatchObject({ code: 'pictureLimit' })
  })

  it('shuffles a lens: six new pictures, saved ones kept in Saved resources only', async () => {
    await enablePictureModel()
    answering(PICTURES, PICTURES)
    const app = makeApp()
    const { id, rootQueryId } = await start(app)
    const early = await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'wide', again: true })
    expect(await early.json()).toMatchObject({ code: 'partNotReady' })
    const first = decodeValue(
      BrainstormAnswer.pictures,
      await (await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'wide' })).json(),
    ).pictures
    const kept = first[0]!.id
    await post(app, `/brainstorms/${id}/saved`, { kind: 'picture', refId: kept })
    const shuffled = decodeValue(
      BrainstormAnswer.pictures,
      await (
        await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'wide', again: true })
      ).json(),
    ).pictures
    expect(shuffled).toHaveLength(6)
    expect(shuffled.map((each) => each.id)).not.toContain(kept)
    expect(await repository.pictures.getPicture(WEBBER, kept)).not.toBeNull()
    expect(await repository.pictures.getPicture(WEBBER, first[1]!.id)).toBeNull()
    await Promise.all(background)
    expect(deleted).toHaveLength(5)
    expect(deleted).toContain(`brainstorm/image/${first[1]!.id}/latest.webp`)
    expect(deleted).not.toContain(`brainstorm/image/${kept}/latest.webp`)
  })
})

describe('ideas', () => {
  it('writes three ideas for a direction, each with its own picture (brainstorming.md, Ideas)', async () => {
    await enablePictureModel()
    const run = answering(DIRECTIONS, IDEAS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const { directions } = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    const written = decodeValue(
      BrainstormAnswer.ideas,
      await (await post(app, `/queries/${directions[0]!.id}/ideas`)).json(),
    )
    expect(written.ideas.map((each) => [each.title, each.picture?.slot])).toEqual([
      ['Idea 0', 'idea'],
      ['Idea 1', 'idea'],
      ['Idea 2', 'idea'],
    ])
    const prompt = run.mock.calls[1]?.[1].messages[1]?.content ?? ''
    expect(prompt).toContain(
      'Query: How can a high street live again?\nDirection: Direction 0: Where next 0?',
    )
  })

  it('refuses ideas for a root or typed query: ideas belong to directions', async () => {
    const app = makeApp()
    const { rootQueryId } = await start(app)
    expect(await (await post(app, `/queries/${rootQueryId}/ideas`)).json()).toMatchObject({
      code: 'invalidQuery',
    })
  })

  it('answers 404 for an unknown query', async () => {
    expect((await post(makeApp(), '/queries/nope/ideas')).status).toBe(404)
    expect((await post(makeApp(), '/queries/nope/directions')).status).toBe(404)
    expect((await post(makeApp(), '/queries/nope/pictures', { lens: 'wide' })).status).toBe(404)
  })
})

describe('speed (brainstorming.md, Speed: choosing a direction to its directions)', () => {
  const viewOf = async (queryId: string) =>
    decodeValue(
      BrainstormAnswer.view,
      await (await makeApp().request(`/queries/${queryId}`, {}, envOf())).json(),
    ).view

  it('writes directions in six D1 rounds and answers them as the view reads them', async () => {
    answering(DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    counted.reset()
    const written = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    // The query with its brainstorm; the tree; the claim; the words' call written down under the
    // rate and the budget; the call set right; the directions written with their part settled.
    expect(counted.rounds()).toBe(6)
    const { directions } = await viewOf(rootQueryId)
    expect(written.directions).toEqual(
      directions.map(({ ideas: _ideas, ...direction }) => direction),
    )
  })

  it('answers stored directions in two D1 rounds, with every set after more', async () => {
    answering(DIRECTIONS, DIRECTIONS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    await post(app, `/queries/${rootQueryId}/directions`)
    const more = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`, { more: true })).json(),
    )
    counted.reset()
    const stored = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    expect(counted.rounds()).toBe(2)
    expect(stored.directions).toEqual(more.directions)
  })

  it('answers a lens’s pictures as the view reads them', async () => {
    await enablePictureModel()
    answering(PICTURES)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    counted.reset()
    const written = decodeValue(
      BrainstormAnswer.pictures,
      await (await post(app, `/queries/${rootQueryId}/pictures`, { lens: 'deep' })).json(),
    )
    // The query; the claim with the model, the room and the tree; the words' call written down; the
    // call set right; the pictures with the model's registry; the jobs; the part settled.
    expect(counted.rounds()).toBe(7)
    const { pictures } = await viewOf(rootQueryId)
    expect(written.pictures).toEqual(
      pictures.map((picture) => ({ ...picture, queuedAt: written.pictures[0]?.queuedAt })),
    )
  })

  it('answers a direction’s ideas as they are stored', async () => {
    await enablePictureModel()
    answering(DIRECTIONS, IDEAS)
    const app = makeApp()
    const { rootQueryId } = await start(app)
    const { directions } = decodeValue(
      BrainstormAnswer.directions,
      await (await post(app, `/queries/${rootQueryId}/directions`)).json(),
    )
    const path = `/queries/${directions[0]!.id}/ideas`
    const written = decodeValue(BrainstormAnswer.ideas, await (await post(app, path)).json())
    const stored = decodeValue(BrainstormAnswer.ideas, await (await post(app, path)).json())
    expect(written.ideas.map((idea) => idea.picture?.state)).toEqual(['queued', 'queued', 'queued'])
    expect(written.ideas).toEqual(
      stored.ideas.map((idea) => ({
        ...idea,
        picture: idea.picture && {
          ...idea.picture,
          queuedAt: idea.picture.queuedAt && written.ideas[0]?.picture?.queuedAt,
        },
      })),
    )
  })
})
