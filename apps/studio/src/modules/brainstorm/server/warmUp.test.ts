import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import {
  PICTURE_SIZE,
  WARM_UP_GAME_ID,
  WARM_UP_JOBS,
  WARM_UP_PROMPT,
} from '../../../shared/brainstorm/limits'
import { aPlayerUid } from '../../../shared/kernel/testing'
import { installTelemetrySink } from '../../../test/telemetrySink'
import { BrainstormRepository } from './repository'
import type { BrainstormApp } from './types'
import { warmUpRoutes } from './warmUp'

/** brainstorming.md, Speed: Warm on arrival. */

const WEBBER = aPlayerUid('webber')

let database: TestDatabase
let ids: number
let sink: ReturnType<typeof installTelemetrySink>

const makeApp = () =>
  new Hono<BrainstormApp>()
    .use('/*', async (c, next) => {
      c.set('brainstormRepository', new BrainstormRepository(database))
      c.set('newId', () => String((ids += 1)))
      c.set('uid', WEBBER)
      c.set('app', null)
      c.set('role', 'member')
      await next()
    })
    .route('/', warmUpRoutes)

const env = () => ({
  MODE: 'production',
  STUDIO_DB: database,
  WORKER_CONNECTIONS: {
    get: () => ({ fetch: async () => new Response('{}') }),
    idFromName: () => 'do',
  },
})

const warm = async () => makeApp().request('/warm', { method: 'POST' }, env())

const jobs = async () =>
  (
    await database
      .prepare('SELECT id, gameId, model, status, task FROM graphicsJobs ORDER BY id')
      .all<{ id: string; gameId: string; model: string; status: string; task: string }>()
  ).results

/** A job of `gameId` that last changed `secondsAgo` seconds ago. */
const jobChanged = async (gameId: string, secondsAgo: number) =>
  database
    .prepare(
      `INSERT INTO graphicsJobs (id, gameId, status, updatedAt)
       VALUES (?, ?, 'done', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?))`,
    )
    .bind(`old-${gameId}-${secondsAgo}`, gameId, `-${secondsAgo} seconds`)
    .run()

beforeEach(async () => {
  database = migratedTestDatabase()
  await database.prepare('UPDATE studioModels SET enabled = 0').run()
  await database
    .prepare(
      "INSERT INTO studioModels (id, displayName, kind, engine) VALUES ('flux2-klein-4b', 'FLUX.2 klein 4B', 'image', 'sd-cpp') ON CONFLICT (id) DO UPDATE SET enabled = 1",
    )
    .run()
  ids = 0
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('POST /warm', () => {
  it('queues two warm-up pictures of the default picture model when the workers are cold', async () => {
    const response = await warm()

    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ queued: WARM_UP_JOBS })
    const queued = await jobs()
    expect(queued).toHaveLength(WARM_UP_JOBS)
    for (const job of queued) {
      expect(job).toMatchObject({
        gameId: WARM_UP_GAME_ID,
        model: 'flux2-klein-4b',
        status: 'queued',
      })
      expect(JSON.parse(job.task)).toMatchObject({
        kind: 'image',
        prompt: WARM_UP_PROMPT,
        width: PICTURE_SIZE,
        height: PICTURE_SIZE,
      })
    }
    sink.expectTelemetry({
      channel: 'trace',
      scope: 'brainstorm',
      message: 'warm-up queued',
      fieldsContaining: { count: WARM_UP_JOBS, model: 'flux2-klein-4b' },
    })
  })

  it.each(['brainstorm', WARM_UP_GAME_ID])(
    'queues nothing while a %s job changed in the last 240 s',
    async (gameId) => {
      await jobChanged(gameId, 60)

      const response = await warm()

      expect(response.status).toBe(202)
      expect(await response.json()).toEqual({ queued: 0 })
      expect(await jobs()).toHaveLength(1)
      sink.expectTelemetry({ channel: 'trace', scope: 'brainstorm', message: 'warm already' })
    },
  )

  it('warms again once the last job is older than 240 s', async () => {
    await jobChanged('brainstorm', 300)
    expect(await (await warm()).json()).toEqual({ queued: WARM_UP_JOBS })
  })

  it('pays no heed to other games’ jobs', async () => {
    await jobChanged('glimpse', 10)
    expect(await (await warm()).json()).toEqual({ queued: WARM_UP_JOBS })
  })

  it('queues nothing when no picture model is offered', async () => {
    await database.prepare('UPDATE studioModels SET enabled = 0').run()

    expect(await (await warm()).json()).toEqual({ queued: 0 })
    expect(await jobs()).toEqual([])
  })
})
