import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase } from '../../../../server/test/testD1'
import type { StudioActor } from '../../../../shared/agentAccess'
import { Codec } from '../../../../shared/kernel'
import {
  pngHeader,
  aPlayerUid,
  decodeValue,
  stringContaining,
  stringMatching,
} from '../../../../shared/kernel/testing'
import type { Role } from '../../../../shared/roles'
import { ModelParameters, type ParameterSchema } from '../../../../shared/types/modelParameters'
import { PlaygroundAnswer } from '../../../../shared/types/playground'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'
import { runInputPathOf } from '../../../../test/runInputPath'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { meshRoutes } from './meshes'
import { MeshRepository } from './meshRepository'
import type { PictureRunDependencies, PictureRunJob } from './pictureRuns'
import { runInputRoutes } from './routes'
import type { PlaygroundApp } from './types'

type Stored = { bytes: Uint8Array; contentType: string }

const WEBBER: StudioActor = {
  kind: 'person',
  uid: aPlayerUid('webber'),
  label: 'Webber',
  tokenId: null,
}
const PICTURE = new Uint8Array([...pngHeader(640, 480), 1])
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0])

let objects: Map<string, Stored>
let jobs: Map<string, PictureRunJob & { gameId: string; maker?: string }>
let queued: { jobId: string; gameId: string; model: string; task: WorkerTaskPayload }[]
let ids: number
let enqueueFails: boolean

/** The chain's parameters as far as these tests set them, and the caller's own default of one. */
const CHAIN_SCHEMA: ParameterSchema = [
  {
    key: 'refine',
    label: 'Refine',
    help: 'Sharpen the shape.',
    level: 'basic',
    group: 'Refine',
    type: 'toggle',
    default: true,
  },
  {
    key: 'triangles',
    label: 'Triangles',
    help: 'How many triangles the model keeps.',
    level: 'basic',
    group: 'Texture',
    type: 'number',
    default: 40000,
    min: 10000,
    max: 400000,
    step: 1000,
    whole: true,
  },
  {
    key: 'texture_size',
    label: 'Texture size',
    help: 'Pixels per side.',
    level: 'basic',
    group: 'Texture',
    type: 'choice',
    default: 1024,
    choices: [512, 1024, 2048, 4096],
  },
]
const CHAIN_DEFAULTS = ModelParameters.defaults(CHAIN_SCHEMA, {
  team: {},
  own: { texture_size: 2048 },
})

const bucket = () => ({
  list: async ({ prefix }: { prefix: string }) => ({
    objects: [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
  }),
  get: async (key: string) => {
    const object = objects.get(key)
    return object ? { body: object.bytes, httpMetadata: { contentType: object.contentType } } : null
  },
})

const dependencies = (): PictureRunDependencies => ({
  models: async () => [
    { id: 'pixal3d', displayName: 'Pixal3D' },
    { id: 'trellis2', displayName: 'TRELLIS.2' },
    { id: 'trellis2-ultrashape', displayName: 'TRELLIS.2 + UltraShape' },
  ],
  parameters: async (modelId) => (modelId === 'trellis2-ultrashape' ? CHAIN_DEFAULTS : []),
  enqueue: vi.fn<PictureRunDependencies['enqueue']>(async (input) => {
    if (enqueueFails) throw new Error('model "pixal3d" is not in the studio registry')
    queued.push(input)
    jobs.set(input.jobId, {
      status: 'queued',
      lastError: null,
      gameId: input.gameId,
      maker: 'member:webber',
    })
  }),
  readJob: async (jobId) => jobs.get(jobId) ?? null,
  putInput: async (key, bytes, contentType) => {
    objects.set(key, { bytes, contentType })
  },
  origin: 'https://studio.minis.gg',
})

const makeApp = (role: Role = 'owner') => {
  const repository = new MeshRepository(migratedTestDatabase())
  const meshDependencies = dependencies()
  const runRoleDependencies = {
    readLocalJob: async (jobId: string) => jobs.get(jobId) ?? null,
  } as unknown as RunRoleDependencies
  return new Hono<PlaygroundApp>()
    .use('/*', async (c, next) => {
      c.set('meshRepository', repository)
      c.set('meshDependencies', meshDependencies)
      c.set('runRoleDeps', runRoleDependencies)
      c.set('now', () => `2026-10-21T12:00:0${ids}.000Z`)
      c.set('newId', () => `mesh-${(ids += 1)}`)
      c.set('uid', WEBBER.uid)
      c.set('app', null)
      c.set('actor', WEBBER)
      c.set('role', role)
      await next()
    })
    .route('/', runInputRoutes)
    .route('/', meshRoutes)
}

const env = () => ({ STUDIO_ASSETS: bucket() })

const make3d = (
  app: ReturnType<typeof makeApp>,
  picture: Uint8Array<ArrayBuffer> = PICTURE,
  model = 'pixal3d',
  parameters?: string,
) => {
  const form = new FormData()
  form.set('file', new File([picture], 'turtle.png', { type: 'image/png' }))
  form.set('modelId', model)
  if (parameters !== undefined) form.set('parameters', parameters)
  return app.request('/meshes', { method: 'POST', body: form }, env())
}

const runs = async (app: ReturnType<typeof makeApp>) =>
  decodeValue(PlaygroundAnswer.meshes, await (await app.request('/meshes', {}, env())).json())
    .meshes

beforeEach(() => {
  objects = new Map()
  jobs = new Map()
  queued = []
  ids = 0
  enqueueFails = false
})

describe('the 3D mode', () => {
  it('lists the enabled mesh models', async () => {
    const response = await makeApp().request('/meshes/models', {}, env())
    expect(await response.json()).toEqual({
      models: [
        { id: 'pixal3d', displayName: 'Pixal3D' },
        { id: 'trellis2', displayName: 'TRELLIS.2' },
        { id: 'trellis2-ultrashape', displayName: 'TRELLIS.2 + UltraShape' },
      ],
    })
  })

  // models-and-profiles.md, "A 3D run's options".
  it("makes a run with the parameters it asks, over its maker's defaults, and keeps them", async () => {
    const app = makeApp()

    const response = await make3d(
      app,
      PICTURE,
      'trellis2-ultrashape',
      JSON.stringify({ refine: false, triangles: 80000 }),
    )

    const made = { refine: false, triangles: 80000, texture_size: 2048 }
    expect(response.status).toBe(201)
    expect(decodeValue(PlaygroundAnswer.mesh, await response.json()).mesh.parameters).toEqual(made)
    expect(queued[0]!.task).toMatchObject({ kind: 'mesh', options: made })
    expect((await runs(app))[0]!.parameters).toEqual(made)
  })

  it("makes a run that asks nothing with its maker's defaults alone", async () => {
    const app = makeApp()

    await make3d(app, PICTURE, 'trellis2-ultrashape')

    expect(queued[0]!.task).toMatchObject({ options: { texture_size: 2048 } })
  })

  it('sends no options for a model that declares no parameters', async () => {
    const app = makeApp()

    await make3d(app)

    expect(queued[0]!.task).not.toHaveProperty('options')
    expect((await runs(app))[0]!.parameters).toEqual({})
  })

  it('refuses a parameter the model lacks, a value out of range and unreadable parameters', async () => {
    const app = makeApp()
    const refused = async (model: string, parameters: string) => {
      const response = await make3d(app, PICTURE, model, parameters)
      const { error } = decodeValue(Codec.object({ error: Codec.string }), await response.json())
      return { status: response.status, error }
    }

    expect(await refused('trellis2-ultrashape', '{"polygons":5}')).toMatchObject({
      status: 400,
      error: stringContaining('polygons is no parameter of this model'),
    })
    expect(await refused('trellis2-ultrashape', '{"triangles":5}')).toMatchObject({
      status: 400,
      error: stringContaining('Triangles'),
    })
    expect(await refused('pixal3d', '{"triangles":80000}')).toMatchObject({
      status: 400,
      error: stringContaining('it takes none'),
    })
    for (const unreadable of ['not json', '[1]', '"refine"']) {
      expect(await refused('trellis2-ultrashape', unreadable)).toMatchObject({
        status: 400,
        error: stringContaining('parameters must be a JSON object'),
      })
    }
    expect(queued).toEqual([])
    expect(await runs(app)).toEqual([])
  })

  // generation-queue.md, "A job's stage".
  it('says where a run in flight is: waiting for a machine, then on one, then in a stage', async () => {
    const app = makeApp()
    await make3d(app, PICTURE, 'trellis2-ultrashape')
    const where = async () => {
      const [run] = await runs(app)
      return { startedAt: run!.startedAt, progress: run!.progress }
    }
    const startedAt = '2026-10-21T12:00:05.000Z'
    const progress = { stage: 'refine', step: 2, steps: 3, at: '2026-10-21T12:01:00.000Z' }

    expect(await where()).toEqual({ startedAt: null, progress: null })
    jobs.set('mesh-1', { status: 'claimed', lastError: null, gameId: '__prototype__', startedAt })
    expect(await where()).toEqual({ startedAt, progress: null })
    jobs.set('mesh-1', {
      status: 'claimed',
      lastError: null,
      gameId: '__prototype__',
      startedAt,
      progress,
    })
    expect(await where()).toEqual({ startedAt, progress })
  })

  it('names no stage once a run has ended, whatever its job last said', async () => {
    const app = makeApp()
    await make3d(app, PICTURE, 'trellis2-ultrashape')
    jobs.set('mesh-1', {
      status: 'failed',
      lastError: 'out of memory',
      gameId: '__prototype__',
      startedAt: '2026-10-21T12:00:05.000Z',
      progress: { stage: 'refine', step: 2, steps: 3, at: '2026-10-21T12:01:00.000Z' },
    })

    const [failed] = await runs(app)

    expect(failed).toMatchObject({ status: 'failed', startedAt: null, progress: null })
  })

  it('queues a mesh job whose picture its worker reads through the run-input route', async () => {
    const app = makeApp()
    const response = await make3d(app)
    expect(response.status).toBe(201)
    const { mesh } = decodeValue(PlaygroundAnswer.mesh, await response.json())
    expect(mesh).toMatchObject({
      id: 'mesh-1',
      modelId: 'pixal3d',
      status: 'pending',
      picturePath: '/api/v1/playground/meshes/mesh-1/picture',
      modelPath: null,
    })
    expect(queued).toHaveLength(1)
    const job = queued[0]!
    expect(job).toMatchObject({ jobId: 'mesh-1', gameId: '__prototype__', model: 'pixal3d' })
    expect(job.task).toMatchObject({
      kind: 'mesh',
      imageUrl: stringMatching(
        /^https:\/\/studio\.minis\.gg\/api\/v1\/playground\/run-input\/mesh-1\/picture-\w{32}$/,
      ),
      ext: 'glb',
    })
    const input = await app.request(runInputPathOf(queued[0]), {}, env())
    expect(input.status).toBe(200)
    // The run's id alone tells nobody where its picture is.
    expect((await app.request('/run-input/mesh-1/picture', {}, env())).status).toBe(404)
    expect(input.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await input.arrayBuffer())).toEqual(PICTURE)
  })

  it('settles a run on read: its GLB once done, served to its owner as a binary glTF', async () => {
    const app = makeApp()
    await make3d(app)
    expect((await runs(app))[0]!.status).toBe('pending')
    jobs.set('mesh-1', { status: 'done', lastError: null, gameId: '__prototype__' })
    objects.set('__prototype__/mesh/mesh-1/latest.glb', {
      bytes: GLB,
      contentType: 'model/gltf-binary',
    })
    const [done] = await runs(app)
    expect(done).toMatchObject({
      status: 'done',
      modelPath: '/api/v1/playground/meshes/mesh-1/model',
      settledAt: '2026-10-21T12:00:01.000Z',
    })
    const model = await app.request('/meshes/mesh-1/model', {}, env())
    expect(model.status).toBe(200)
    expect(model.headers.get('content-type')).toBe('model/gltf-binary')
    expect(new Uint8Array(await model.arrayBuffer())).toEqual(GLB)
    const picture = await app.request('/meshes/mesh-1/picture', {}, env())
    expect(picture.status).toBe(200)
    // A finished job's input is no longer served to workers.
    expect((await app.request(runInputPathOf(queued[0]), {}, env())).status).toBe(404)
  })

  it("settles a failed run with the worker's reason", async () => {
    const app = makeApp()
    await make3d(app)
    jobs.set('mesh-1', {
      status: 'failed',
      lastError: 'out of device memory within the 16.5 GiB budget',
      gameId: '__prototype__',
    })
    expect((await runs(app))[0]).toMatchObject({
      status: 'failed',
      error: 'out of device memory within the 16.5 GiB budget',
      modelPath: null,
    })
  })

  it('follows its job when a failed run is run again', async () => {
    const app = makeApp()
    await make3d(app)
    jobs.set('mesh-1', { status: 'failed', lastError: 'out of memory', gameId: '__prototype__' })
    expect((await runs(app))[0]).toMatchObject({ status: 'failed' })
    jobs.set('mesh-1', { status: 'claimed', lastError: null, gameId: '__prototype__' })
    expect((await runs(app))[0]).toMatchObject({ status: 'pending', error: null, settledAt: null })
    jobs.set('mesh-1', { status: 'done', lastError: null, gameId: '__prototype__' })
    expect((await runs(app))[0]).toMatchObject({ status: 'done', error: null })
  })

  it('lists the newest run first', async () => {
    const app = makeApp()
    await make3d(app)
    await make3d(app, PICTURE, 'trellis2')
    expect((await runs(app)).map((mesh) => mesh.modelId)).toEqual(['trellis2', 'pixal3d'])
  })

  it('refuses what it cannot run, before anything is queued', async () => {
    const app = makeApp()
    expect((await make3d(app, PICTURE, 'hunyuan-image')).status).toBe(400)
    expect((await make3d(app, new Uint8Array([1, 2, 3]))).status).toBe(422)
    expect((await make3d(app, new Uint8Array(8 * 1024 * 1024 + 1))).status).toBe(413)
    const noFile = new FormData()
    noFile.set('modelId', 'pixal3d')
    expect((await app.request('/meshes', { method: 'POST', body: noFile }, env())).status).toBe(400)
    const noModel = new FormData()
    noModel.set('file', new File([PICTURE], 'p.png'))
    expect((await app.request('/meshes', { method: 'POST', body: noModel }, env())).status).toBe(
      400,
    )
    expect(queued).toHaveLength(0)
    expect(await runs(app)).toEqual([])
  })

  it('records a run that could not be queued as failed, with the reason', async () => {
    enqueueFails = true
    const app = makeApp()
    const response = await make3d(app)
    expect(response.status).toBe(502)
    expect((await runs(app))[0]).toMatchObject({
      status: 'failed',
      error: 'model "pixal3d" is not in the studio registry',
    })
  })

  it("serves a run's files to its owner only", async () => {
    const app = makeApp()
    expect((await app.request('/meshes/nobody/model', {}, env())).status).toBe(404)
    expect((await app.request('/meshes/nobody/picture', {}, env())).status).toBe(404)
    await make3d(app)
    // Pending: no model yet.
    expect((await app.request('/meshes/mesh-1/model', {}, env())).status).toBe(404)
  })
})
