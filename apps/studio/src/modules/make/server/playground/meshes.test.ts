import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase } from '../../../../server/test/testD1'
import type { StudioActor } from '../../../../shared/agentAccess'
import { pngHeader, aPlayerUid, decodeValue } from '../../../../shared/kernel/testing'
import type { Role } from '../../../../shared/roles'
import { PlaygroundAnswer } from '../../../../shared/types/playground'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'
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
let jobs: Map<string, PictureRunJob & { gameId: string }>
let queued: { jobId: string; gameId: string; model: string; task: WorkerTaskPayload }[]
let ids: number
let enqueueFails: boolean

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
  ],
  enqueue: vi.fn<PictureRunDependencies['enqueue']>(async (input) => {
    if (enqueueFails) throw new Error('model "pixal3d" is not in the studio registry')
    queued.push(input)
    jobs.set(input.jobId, { status: 'queued', lastError: null, gameId: input.gameId })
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
) => {
  const form = new FormData()
  form.set('file', new File([picture], 'turtle.png', { type: 'image/png' }))
  form.set('modelId', model)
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
      ],
    })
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
      imageUrl: 'https://studio.minis.gg/api/v1/playground/run-input/mesh-1/picture',
      ext: 'glb',
    })
    const input = await app.request('/run-input/mesh-1/picture', {}, env())
    expect(input.status).toBe(200)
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
    expect((await app.request('/run-input/mesh-1/picture', {}, env())).status).toBe(404)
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
