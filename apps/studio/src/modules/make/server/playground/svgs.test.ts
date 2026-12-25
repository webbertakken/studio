import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase } from '../../../../server/test/testD1'
import type { StudioActor } from '../../../../shared/agentAccess'
import {
  pngHeader,
  aPlayerUid,
  decodeValue,
  stringMatching,
} from '../../../../shared/kernel/testing'
import type { Role } from '../../../../shared/roles'
import { PlaygroundAnswer } from '../../../../shared/types/playground'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'
import { runInputPathOf } from '../../../../test/runInputPath'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import type { PictureRunDependencies, PictureRunJob } from './pictureRuns'
import { runInputRoutes } from './routes'
import { SvgRepository } from './svgRepository'
import { svgRoutes } from './svgs'
import type { PlaygroundApp } from './types'

type Stored = { bytes: Uint8Array; contentType: string }

const WEBBER: StudioActor = {
  kind: 'person',
  uid: aPlayerUid('webber'),
  label: 'Webber',
  tokenId: null,
}
const OTHER: StudioActor = { ...WEBBER, uid: aPlayerUid('other'), label: 'Other' }
const PICTURE = new Uint8Array([...pngHeader(640, 480), 1])
const DRAWING = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 1024 768"><rect/></svg>',
)

let objects: Map<string, Stored>
let jobs: Map<string, PictureRunJob & { gameId: string; maker?: string }>
let queued: { jobId: string; gameId: string; model: string; task: WorkerTaskPayload }[]
let ids: number
let enqueueFails: boolean
let models: { id: string; displayName: string }[]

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
  models: async () => models,
  parameters: async () => [],
  enqueue: vi.fn<PictureRunDependencies['enqueue']>(async (input) => {
    if (enqueueFails) throw new Error('model "unlimited-svg" is not in the studio registry')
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

const repository = () => new SvgRepository(migratedTestDatabase())

const makeApp = (svgRepository = repository(), actor = WEBBER, role = 'owner' as Role) => {
  const svgDependencies = dependencies()
  const runRoleDependencies = {
    readLocalJob: async (jobId: string) => jobs.get(jobId) ?? null,
  } as unknown as RunRoleDependencies
  return new Hono<PlaygroundApp>()
    .use('/*', async (c, next) => {
      c.set('svgRepository', svgRepository)
      c.set('svgDependencies', svgDependencies)
      c.set('runRoleDeps', runRoleDependencies)
      c.set('now', () => `2026-12-06T12:00:0${ids}.000Z`)
      c.set('newId', () => `svg-${(ids += 1)}`)
      c.set('uid', actor.uid)
      c.set('app', null)
      c.set('actor', actor)
      c.set('role', role)
      await next()
    })
    .route('/', runInputRoutes)
    .route('/', svgRoutes)
}

const env = () => ({ STUDIO_ASSETS: bucket() })

const makeSvg = (
  app: ReturnType<typeof makeApp>,
  fields: { picture?: Uint8Array<ArrayBuffer>; modelId?: string; temperature?: string } = {},
) => {
  const form = new FormData()
  form.set('file', new File([fields.picture ?? PICTURE], 'logo.png', { type: 'image/png' }))
  if (fields.modelId !== undefined) form.set('modelId', fields.modelId)
  if (fields.temperature !== undefined) form.set('temperature', fields.temperature)
  return app.request('/svgs', { method: 'POST', body: form }, env())
}

const runs = async (app: ReturnType<typeof makeApp>) =>
  decodeValue(PlaygroundAnswer.svgs, await (await app.request('/svgs', {}, env())).json()).svgs

beforeEach(() => {
  objects = new Map()
  jobs = new Map()
  queued = []
  ids = 0
  enqueueFails = false
  models = [{ id: 'unlimited-svg', displayName: 'Unlimited-SVG' }]
})

describe('SVG runs (playground.md, SVG)', () => {
  it('queues a greedy svg job on the first enabled model, its picture served by the run-input route', async () => {
    const app = makeApp()
    const response = await makeSvg(app)
    expect(response.status).toBe(201)
    const { svg } = decodeValue(PlaygroundAnswer.svg, await response.json())
    expect(svg).toMatchObject({
      id: 'svg-1',
      modelId: 'unlimited-svg',
      temperature: 0,
      status: 'pending',
      drawingPath: null,
    })
    expect(queued).toEqual([
      {
        jobId: 'svg-1',
        gameId: '__prototype__',
        model: 'unlimited-svg',
        prompt: '',
        task: {
          kind: 'svg',
          imageUrl: stringMatching(
            /^https:\/\/studio\.minis\.gg\/api\/v1\/playground\/run-input\/svg-1\/picture-\w{32}$/,
          ),
          temperature: 0,
          ext: 'svg',
        },
      },
    ])
    const input = await app.request(runInputPathOf(queued[0]), {}, env())
    expect(input.status).toBe(200)
    // The run's id alone tells nobody where its picture is.
    expect((await app.request('/run-input/svg-1/picture', {}, env())).status).toBe(404)
    expect(new Uint8Array(await input.arrayBuffer())).toEqual(PICTURE)
  })

  it('takes a named model and a temperature', async () => {
    models = [
      { id: 'other-svg', displayName: 'Another SVG' },
      { id: 'unlimited-svg', displayName: 'Unlimited-SVG' },
    ]
    const app = makeApp()
    expect((await makeSvg(app, { modelId: 'unlimited-svg', temperature: '0.6' })).status).toBe(201)
    expect(queued[0]).toMatchObject({ model: 'unlimited-svg', task: { temperature: 0.6 } })
    expect((await runs(app))[0]).toMatchObject({ modelId: 'unlimited-svg', temperature: 0.6 })
  })

  it('settles a run on read and answers its drawing to its owner, sandboxed and as a download', async () => {
    const app = makeApp()
    await makeSvg(app)
    jobs.set('svg-1', { status: 'done', lastError: null, gameId: '__prototype__' })
    objects.set('__prototype__/svg/svg-1/latest.svg', {
      bytes: DRAWING,
      contentType: 'application/octet-stream',
    })
    const one = await app.request('/svgs/svg-1', {}, env())
    expect(decodeValue(PlaygroundAnswer.svg, await one.json()).svg).toMatchObject({
      status: 'done',
      drawingPath: '/api/v1/playground/svgs/svg-1/drawing',
      settledAt: '2026-12-06T12:00:01.000Z',
    })
    const drawing = await app.request('/svgs/svg-1/drawing', {}, env())
    expect(drawing.status).toBe(200)
    expect(drawing.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8')
    expect(drawing.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    )
    expect(drawing.headers.get('x-content-type-options')).toBe('nosniff')
    expect(drawing.headers.get('content-disposition')).toBe('attachment; filename="svg-1.svg"')
    expect(new Uint8Array(await drawing.arrayBuffer())).toEqual(DRAWING)
    expect((await app.request(runInputPathOf(queued[0]), {}, env())).status).toBe(404)
  })

  it("settles a failed run with the worker's reason", async () => {
    const app = makeApp()
    await makeSvg(app)
    jobs.set('svg-1', {
      status: 'failed',
      lastError: 'the picture cannot be used: no SVG in the output',
      gameId: '__prototype__',
    })
    expect((await runs(app))[0]).toMatchObject({
      status: 'failed',
      error: 'the picture cannot be used: no SVG in the output',
      drawingPath: null,
    })
  })

  it('follows its job when a failed run is run again', async () => {
    const app = makeApp()
    await makeSvg(app)
    jobs.set('svg-1', {
      status: 'failed',
      lastError: 'no SVG in the output',
      gameId: '__prototype__',
    })
    expect((await runs(app))[0]).toMatchObject({ status: 'failed' })
    jobs.set('svg-1', { status: 'queued', lastError: null, gameId: '__prototype__' })
    expect((await runs(app))[0]).toMatchObject({ status: 'pending', error: null, settledAt: null })
    jobs.set('svg-1', { status: 'done', lastError: null, gameId: '__prototype__' })
    objects.set('__prototype__/svg/svg-1/latest.svg', {
      bytes: DRAWING,
      contentType: 'application/octet-stream',
    })
    expect((await runs(app))[0]).toMatchObject({
      status: 'done',
      error: null,
      drawingPath: '/api/v1/playground/svgs/svg-1/drawing',
    })
    expect((await app.request('/svgs/svg-1/drawing', {}, env())).status).toBe(200)
  })

  it('lists the newest run first', async () => {
    const app = makeApp()
    await makeSvg(app)
    await makeSvg(app, { temperature: '0.5' })
    expect((await runs(app)).map((svg) => svg.temperature)).toEqual([0.5, 0])
  })

  it('refuses what it cannot run, before anything is queued', async () => {
    const app = makeApp()
    expect((await makeSvg(app, { modelId: 'pixal3d' })).status).toBe(400)
    expect((await makeSvg(app, { temperature: '1.5' })).status).toBe(400)
    expect((await makeSvg(app, { temperature: 'warm' })).status).toBe(400)
    expect((await makeSvg(app, { picture: new Uint8Array([1, 2, 3]) })).status).toBe(422)
    expect((await makeSvg(app, { picture: new Uint8Array(8 * 1024 * 1024 + 1) })).status).toBe(413)
    const noFile = new FormData()
    expect((await app.request('/svgs', { method: 'POST', body: noFile }, env())).status).toBe(400)
    expect(queued).toHaveLength(0)
    expect(await runs(app)).toEqual([])
  })

  it('refuses a run while no svg model is enabled', async () => {
    models = []
    const response = await makeSvg(makeApp())
    expect(response.status).toBe(503)
    expect(queued).toHaveLength(0)
  })

  it('records a run that could not be queued as failed, with the reason', async () => {
    enqueueFails = true
    const app = makeApp()
    expect((await makeSvg(app)).status).toBe(502)
    expect((await runs(app))[0]).toMatchObject({
      status: 'failed',
      error: 'model "unlimited-svg" is not in the studio registry',
    })
  })

  it('keeps a run and its drawing to its owner', async () => {
    const shared = repository()
    const app = makeApp(shared)
    await makeSvg(app)
    jobs.set('svg-1', { status: 'done', lastError: null, gameId: '__prototype__' })
    objects.set('__prototype__/svg/svg-1/latest.svg', {
      bytes: DRAWING,
      contentType: 'application/octet-stream',
    })
    const stranger = makeApp(shared, OTHER)
    expect((await stranger.request('/svgs/svg-1', {}, env())).status).toBe(404)
    expect((await stranger.request('/svgs/svg-1/drawing', {}, env())).status).toBe(404)
    expect(await runs(stranger)).toEqual([])
    // Pending runs have no drawing yet.
    await makeSvg(app)
    expect((await app.request('/svgs/svg-2/drawing', {}, env())).status).toBe(404)
  })
})
