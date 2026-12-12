/**
 * The model conversion routes (docs/specs/015-studio/model-conversion.md): queue a `model_convert`
 * job for a game, and read its status and report.
 */
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { Permission } from '../../../../shared/kernel'
import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import { adminPermissions, creatorPermissions } from '../../../../shared/auth/permissionFixtures'
import { ModelConversionAnswer } from '../../../../shared/types/modelConversion'
import type { GraphicsApp } from '../types'
import { notifyJobCreated } from '../WorkerConnections/doClient'
import { modelConversionRoutes } from './modelConversions'
import { makeStudioTestDatabase, type RegistryTestDatabase } from './test/registryTestDatabase'

vi.mock('../WorkerConnections/doClient', () => ({
  notifyJobCreated: vi.fn(async () => undefined),
}))

const TASK = {
  kind: 'model_convert',
  source: 'hf:zarqankhn/quickdraw-345-tflite@f978d83cfc41fa3c76435a4c96417e055220c735',
  file: 'quickdraw_model_int8.tflite',
  labels: 'labels.txt',
  converter: 'tf2onnx',
  opset: 13,
  gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
  recipe: 'quickdraw-issue-19',
  polarities: ['inkOnDark', 'darkOnLight'],
  referenceCount: 20,
}

function makeApp(database: RegistryTestDatabase, permissions: Permission[] = adminPermissions()) {
  return new Hono<GraphicsApp>()
    .use('*', async (c, next) => {
      c.set('database', database as never)
      c.set('permissions', permissions)
      c.set('uid', aPlayerUid('webber'))
      await next()
    })
    .route('/', modelConversionRoutes)
}

/** The bindings the routes reach: the Durable Object they notify (mocked above). */
const ENV = { WORKER_CONNECTIONS: {} }

const queue = (app: ReturnType<typeof makeApp>, body: unknown) =>
  app.request(
    '/model-conversions',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    ENV,
  )

const jobRow = (database: RegistryTestDatabase, id: string) =>
  database
    .select()
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, 'doodleGames'), eq(graphicsJobs.id, id)))
    .get()

beforeEach(() => {
  vi.mocked(notifyJobCreated).mockClear()
})

describe('POST /model-conversions', () => {
  it('queues a model_convert job for the game with model tf2onnx, on the CPU', async () => {
    const database = makeStudioTestDatabase()

    const response = await queue(makeApp(database), { gameId: 'doodleGames', task: TASK })

    expect(response.status).toBe(201)
    const answer = ModelConversionAnswer.queued(await response.json())
    if (!answer.ok) throw new Error(answer.violation.message)
    const { id } = answer.value.conversion
    expect(answer.value.conversion).toEqual({
      id,
      gameId: 'doodleGames',
      assetName: `doodleGames/model_convert/${id}`,
    })
    const row = await jobRow(database, id)
    expect(row).toMatchObject({
      status: 'queued',
      kind: 'model_convert',
      model: 'tf2onnx',
      vramGbEstimate: 0,
      attempts: 0,
    })
    expect(JSON.parse(row!.task!)).toEqual(TASK)
    expect(JSON.parse(row!.modelSource!)).toMatchObject({ engine: 'convert', files: [] })
    expect(notifyJobCreated).toHaveBeenCalledTimes(1)
  })

  it('refuses a task outside the spec with 400, naming the field, and queues nothing', async () => {
    const database = makeStudioTestDatabase()

    const response = await queue(makeApp(database), {
      gameId: 'doodleGames',
      task: { ...TASK, source: 'hf:zarqankhn/quickdraw-345-tflite@main' },
    })

    expect(response.status).toBe(400)
    expect(await response.text()).toContain('task.source')
    expect(await database.select().from(graphicsJobs).all()).toEqual([])
    expect(notifyJobCreated).not.toHaveBeenCalled()
  })

  it.each(['', 'doodle/../games', 'a b'])('refuses the game id %o with 400', async (gameId) => {
    const response = await queue(makeApp(makeStudioTestDatabase()), { gameId, task: TASK })
    expect(response.status).toBe(400)
  })

  it('refuses a creator without a role on the game with 403', async () => {
    const app = makeApp(makeStudioTestDatabase(), creatorPermissions('bonaken'))
    const response = await queue(app, { gameId: 'doodleGames', task: TASK })
    expect(response.status).toBe(403)
  })

  it("lets the game's creator queue one", async () => {
    const app = makeApp(makeStudioTestDatabase(), creatorPermissions('doodleGames'))
    const response = await queue(app, { gameId: 'doodleGames', task: TASK })
    expect(response.status).toBe(201)
  })

  it('answers 503 and queues nothing when tf2onnx is disabled', async () => {
    const database = makeStudioTestDatabase()
    await database
      .update(studioModels)
      .set({ enabled: 0 })
      .where(eq(studioModels.id, 'tf2onnx'))
      .run()

    const response = await queue(makeApp(database), { gameId: 'doodleGames', task: TASK })

    expect(response.status).toBe(503)
    expect(await database.select().from(graphicsJobs).all()).toEqual([])
  })
})

describe('GET /model-conversions/:id', () => {
  const read = (app: ReturnType<typeof makeApp>, id: string, game = 'doodleGames') =>
    app.request(`/model-conversions/${id}?game=${game}`, {}, ENV)

  const queued = async (database: RegistryTestDatabase) => {
    const response = await queue(makeApp(database), { gameId: 'doodleGames', task: TASK })
    const answer = ModelConversionAnswer.queued(await response.json())
    if (!answer.ok) throw new Error(answer.violation.message)
    return answer.value.conversion.id
  }

  it('reads a queued job without a report or a file', async () => {
    const database = makeStudioTestDatabase()
    const id = await queued(database)

    const response = await read(makeApp(database), id)

    expect(response.status).toBe(200)
    const answer = ModelConversionAnswer.status(await response.json())
    expect(answer).toEqual({
      ok: true,
      value: {
        conversion: {
          id,
          gameId: 'doodleGames',
          status: 'queued',
          attempts: 0,
          lastError: null,
          completedAt: null,
          assetPath: null,
          report: null,
        },
      },
    })
  })

  it("reads a done job's report as the worker sent it and the path of its file", async () => {
    const database = makeStudioTestDatabase()
    const id = await queued(database)
    const report = { kind: 'model_convert', sha256: 'ab'.repeat(32), extra: { kept: true } }
    await database
      .update(graphicsJobs)
      .set({
        status: 'done',
        completedAt: '2026-11-05T12:00:00.000Z',
        generationMeta: JSON.stringify(report),
      })
      .where(eq(graphicsJobs.id, id))
      .run()

    const answer = ModelConversionAnswer.status(await (await read(makeApp(database), id)).json())

    expect(answer.ok && answer.value.conversion).toMatchObject({
      status: 'done',
      completedAt: '2026-11-05T12:00:00.000Z',
      assetPath: `/graphics/api/assets/doodleGames/model_convert/${id}/latest.onnx`,
      report,
    })
  })

  it("reads a failed job's error", async () => {
    const database = makeStudioTestDatabase()
    const id = await queued(database)
    await database
      .update(graphicsJobs)
      .set({ status: 'failed', attempts: 3, lastError: 'convert: tf2onnx exited 1' })
      .where(eq(graphicsJobs.id, id))
      .run()

    const answer = ModelConversionAnswer.status(await (await read(makeApp(database), id)).json())

    expect(answer.ok && answer.value.conversion).toMatchObject({
      status: 'failed',
      attempts: 3,
      lastError: 'convert: tf2onnx exited 1',
      assetPath: null,
    })
  })

  it('answers 404 for a job of another game or another kind', async () => {
    const database = makeStudioTestDatabase()
    const id = await queued(database)
    await database
      .insert(graphicsJobs)
      .values({ id: 'picture-1', gameId: 'doodleGames', kind: 'image', status: 'queued' })
      .run()

    expect((await read(makeApp(database), id, 'bonaken')).status).toBe(404)
    expect((await read(makeApp(database), 'picture-1')).status).toBe(404)
  })

  it('refuses a creator without a role on the game with 403', async () => {
    const database = makeStudioTestDatabase()
    const id = await queued(database)
    const response = await read(makeApp(database, creatorPermissions('bonaken')), id)
    expect(response.status).toBe(403)
  })
})
