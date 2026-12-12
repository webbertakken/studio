import {
  pngHeader,
  anyInstanceOf,
  closeTo,
  objectContaining,
  stringContaining,
  aPlayerUid,
  decodeValue,
} from '../../../../shared/kernel/testing'
import { PROTOTYPE_PROJECT_ID } from '../../../../shared/kernel'
import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../shared/storage/index', async () => {
  const actual = await vi.importActual<typeof import('../../../../shared/storage')>(
    '../../../shared/storage/index',
  )
  return {
    ...actual,
    uploadAsset: vi.fn(
      async (
        bucket: FakeBucket,
        input: {
          game: string
          type: string
          name: string
          ext: string
          data: ArrayBuffer
          contentType: string
        },
      ) => {
        bucket.objects.set(`${input.game}/${input.type}/${input.name}/latest.${input.ext}`, {
          bytes: new Uint8Array(input.data),
          contentType: input.contentType,
        })
        return { version: 1, versionedKey: 'k', latestKey: 'l' }
      },
    ),
  }
})

import type { StudioActor } from '../../../../shared/agentAccess'
import { adminPermissions, creatorPermissions } from '../../../../shared/auth/permissionFixtures'
import type { HostedCall } from '../../../../shared/hosted/calls'
import { PlaygroundAnswer } from '../../../../shared/types/playground'
import { migratedTestDatabase } from '../../../../server/test/testD1'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { PlaygroundRepository } from './repository'
import { playgroundRoutes, runInputRoutes } from './routes'
import type { PlaygroundApp } from './types'

type FakeBucket = { objects: Map<string, { bytes: Uint8Array; contentType: string }> }

const bucketOf = (bucket: FakeBucket) => ({
  objects: bucket.objects,
  list: async ({ prefix }: { prefix: string }) => ({
    objects: [...bucket.objects.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => ({ key })),
  }),
  get: async (key: string) => {
    const object = bucket.objects.get(key)
    return object
      ? {
          body: object.bytes,
          arrayBuffer: async () => object.bytes.slice().buffer,
          httpMetadata: { contentType: object.contentType },
        }
      : null
  },
})

const WEBBER: StudioActor = {
  kind: 'person',
  uid: aPlayerUid('webber'),
  label: 'Webber',
  tokenId: null,
}
const PICTURE = new Uint8Array([...pngHeader(800, 600), 1])

let repository: PlaygroundRepository
let bucket: FakeBucket
let ids: number
let dependencies: RunRoleDependencies
let calls: Map<string, HostedCall>

const makeApp = (permissions = adminPermissions()) =>
  new Hono<PlaygroundApp>()
    .use('/*', async (c, next) => {
      c.set('playgroundRepository', repository)
      c.set('runRoleDeps', dependencies)
      c.set('now', () => `2026-10-07T12:00:0${ids}.000Z`)
      c.set('newId', () => `img-${(ids += 1)}`)
      c.set('uid', WEBBER.uid)
      c.set('actor', WEBBER)
      c.set('permissions', permissions)
      await next()
    })
    .route('/', runInputRoutes)
    .route('/', playgroundRoutes)

const env = () => ({ STUDIO_ASSETS: bucketOf(bucket) })

const post = (app: ReturnType<typeof makeApp>, path: string, body: unknown) =>
  app.request(
    path,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env(),
  )

const upload = async (app: ReturnType<typeof makeApp>) => {
  const form = new FormData()
  form.set('file', new File([PICTURE], 'p.png', { type: 'image/png' }))
  const response = await app.request('/images', { method: 'POST', body: form }, env())
  return decodeValue(PlaygroundAnswer.image, await response.json())
}

const thread = async (app: ReturnType<typeof makeApp>) =>
  decodeValue(PlaygroundAnswer.images, await (await app.request('/images', {}, env())).json())
    .images

beforeEach(() => {
  repository = new PlaygroundRepository(migratedTestDatabase())
  bucket = { objects: new Map() }
  ids = 0
  calls = new Map()
  const local = new Map<string, { status: string; lastError: string | null; gameId: string }>()
  dependencies = {
    // The global defaults the studio runs today: a hosted Change and Generate, a local Remove.
    roles: {
      defaults: async () => ({ remove: 'lama', change: 'flux-3', generate: 'z-image-turbo' }),
      overrides: async () => [],
    },
    enqueueLocal: vi.fn<RunRoleDependencies['enqueueLocal']>(async (input) => {
      local.set(input.jobId, { status: 'queued', lastError: null, gameId: input.gameId })
    }),
    putInput: vi.fn(async (key: string, bytes: Uint8Array, contentType: string) => {
      bucket.objects.set(key, { bytes, contentType })
    }),
    gateway: {
      submit: vi.fn<RunRoleDependencies['gateway']['submit']>(async (input) => {
        const call = {
          id: input.id,
          status: 'submitted',
          error: null,
          reason: null,
          assetName: input.assetName,
        } as HostedCall
        calls.set(input.id, call)
        return { ok: true as const, call }
      }),
      advance: vi.fn(async (id: string) => calls.get(id) ?? null),
    },
    readLocalJob: vi.fn(async (jobId: string) => local.get(jobId) ?? null),
    origin: 'https://studio.minis.gg',
    now: () => '2026-10-07T12:00:00.000Z',
  }
})

describe('the Playground thread', () => {
  it('uploads a picture into the thread, ready at once', async () => {
    const app = makeApp()
    const { image } = await upload(app)
    expect(image).toMatchObject({
      origin: 'upload',
      status: 'done',
      width: 800,
      height: 600,
      estimateMicroUsd: 0,
    })
    expect(image.picturePath).toBe(`/playground/api/images/${image.id}/picture`)
    const served = await app.request(
      (image.picturePath ?? '').replace('/playground/api', ''),
      {},
      env(),
    )
    expect(served.headers.get('content-type')).toBe('image/png')
  })

  it('refuses a file that is not a picture', async () => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array([1, 2, 3])], 'x.txt'))
    expect((await makeApp().request('/images', { method: 'POST', body: form }, env())).status).toBe(
      422,
    )
  })

  it('generates on the workers, pending until its job is done', async () => {
    const app = makeApp()
    const response = await post(app, '/images/generate', { prompt: 'a busy harbour at dawn' })
    expect(response.status).toBe(202)
    const { image } = decodeValue(PlaygroundAnswer.image, await response.json())
    expect(image).toMatchObject({
      origin: 'generate',
      role: 'generate',
      modelId: 'z-image-turbo',
      route: 'local',
      status: 'pending',
    })
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({ gameId: PROTOTYPE_PROJECT_ID }),
    )

    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PROTOTYPE_PROJECT_ID,
    })
    const [settled] = await thread(app)
    expect(settled).toMatchObject({
      id: image.id,
      status: 'done',
      picturePath: `/playground/api/images/${image.id}/picture`,
    })
  })

  it('generates a square picture when asked, and refuses a size it does not know', async () => {
    const app = makeApp()
    const { image } = decodeValue(
      PlaygroundAnswer.image,
      await (await post(app, '/images/generate', { prompt: 'an owl', size: 'square' })).json(),
    )
    expect(image).toMatchObject({ width: 1024, height: 1024 })
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({ task: objectContaining({ width: 1024, height: 1024 }) }),
    )
    const refused = await post(app, '/images/generate', { prompt: 'an owl', size: 'huge' })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({ error: 'size is landscape, square or small-square' })
  })

  it('generates a small square picture at 512 when asked', async () => {
    const app = makeApp()
    const { image } = decodeValue(
      PlaygroundAnswer.image,
      await (
        await post(app, '/images/generate', { prompt: 'an owl', size: 'small-square' })
      ).json(),
    )
    expect(image).toMatchObject({ width: 512, height: 512 })
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({ task: objectContaining({ width: 512, height: 512 }) }),
    )
  })

  it('records the size the model made, not the size it asked for', async () => {
    const app = makeApp()
    const { image } = decodeValue(
      PlaygroundAnswer.image,
      await (await post(app, '/images/generate', { prompt: 'an owl in the snow' })).json(),
    )
    expect(image).toMatchObject({ width: 1184, height: 880 })
    // The model answered 1200 × 896 (Nano Banana does): the landed picture is the truth.
    bucket.objects.set(`${PROTOTYPE_PROJECT_ID}/image/${image.id}/latest.png`, {
      bytes: new Uint8Array([...pngHeader(1200, 896), 1]),
      contentType: 'image/png',
    })
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PROTOTYPE_PROJECT_ID,
    })

    expect((await thread(app))[0]).toMatchObject({ status: 'done', width: 1200, height: 896 })
    expect((await thread(app))[0]).toMatchObject({ width: 1200, height: 896 })
  })

  it('iterates on a picture through the hosted Change default, with its price, and shows a failure', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const response = await post(app, `/images/${parent.id}/iterate`, {
      prompt: 'make the sky stormy',
    })
    expect(response.status).toBe(202)
    const { image } = decodeValue(PlaygroundAnswer.image, await response.json())
    expect(image).toMatchObject({
      parentId: parent.id,
      origin: 'iterate',
      role: 'change',
      modelId: 'flux-3',
      route: 'hosted',
    })
    expect(image.estimateMicroUsd).toBeGreaterThan(0)
    expect(dependencies.gateway.submit).toHaveBeenCalledWith(
      objectContaining({
        mode: 'edit',
        request: objectContaining({ instruction: 'make the sky stormy' }),
      }),
    )
    calls.set(image.id, { ...calls.get(image.id)!, status: 'failed', error: 'moderated' })
    const settled = (await thread(app)).find((each) => each.id === image.id)
    expect(settled).toMatchObject({ status: 'failed', error: 'moderated', picturePath: null })
  })

  it('says why a run did not start, and records nothing', async () => {
    const app = makeApp()
    const response = await post(app, '/images/generate', { prompt: 'x', modelId: 'lama' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ reason: 'wrong-mode' })
    expect(await thread(app)).toEqual([])
  })

  it('keeps the Playground from an account with no studio role', async () => {
    expect((await makeApp([]).request('/images', {}, env())).status).toBe(403)
    expect(
      (await makeApp(creatorPermissions('findTheDifferences')).request('/images', {}, env()))
        .status,
    ).toBe(200)
  })
})

describe('the run input route', () => {
  it('serves a local run its input only while its job is in flight', async () => {
    const app = makeApp()
    bucket.objects.set(`${PROTOTYPE_PROJECT_ID}/run-inputs/run-9-picture`, {
      bytes: PICTURE,
      contentType: 'image/png',
    })
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'claimed',
      lastError: null,
      gameId: PROTOTYPE_PROJECT_ID,
    })
    expect((await app.request('/run-input/run-9/picture', {}, env())).status).toBe(200)
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PROTOTYPE_PROJECT_ID,
    })
    expect((await app.request('/run-input/run-9/picture', {}, env())).status).toBe(404)
    expect((await app.request('/run-input/run-9/secret', {}, env())).status).toBe(404)
  })
})

describe('Edit image', () => {
  const shape = {
    id: 'shape-1',
    kind: 'circle',
    x: 0.2,
    y: 0.3,
    width: 0.2,
    height: 0.2,
    side: 'right',
    prompt: '',
  }

  const edit = async (
    app: ReturnType<typeof makeApp>,
    parentId: string,
    fields: Record<string, unknown>,
  ) => {
    const form = new FormData()
    form.set('mask', new File([new Uint8Array([9])], 'mask.png', { type: 'image/png' }))
    form.set('edit', JSON.stringify({ shape, ...fields }))
    return app.request(`/images/${parentId}/edit`, { method: 'POST', body: form }, env())
  }

  it("removes by name, from the prompt after its verb, with the shape's box and mask", async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const response = await edit(app, parent.id, {
      prompt: 'Remove the red bicycle',
      role: 'remove',
    })
    expect(response.status).toBe(202)
    const { image } = decodeValue(PlaygroundAnswer.image, await response.json())
    expect(image).toMatchObject({
      origin: 'edit',
      role: 'remove',
      modelId: 'lama',
      route: 'local',
      status: 'pending',
      parentId: parent.id,
    })
    expect(image.shape).toMatchObject({ kind: 'circle', x: 0.2 })
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({
        task: objectContaining({
          maskUrl: stringContaining(`/run-input/${image.id}/mask`),
        }),
      }),
    )
  })

  it('changes through the hosted default with the box, then lands to be composited, and takes the composite once', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const response = await edit(app, parent.id, {
      prompt: 'change the mug to blue',
      role: 'change',
    })
    const { image } = decodeValue(PlaygroundAnswer.image, await response.json())
    expect(dependencies.gateway.submit).toHaveBeenCalledWith(
      objectContaining({
        mode: 'edit',
        request: objectContaining({
          instruction: 'change the mug to blue',
          box: { left: 0.2, top: 0.3, right: closeTo(0.4), bottom: closeTo(0.5) },
        }),
        pictures: objectContaining({ mask: anyInstanceOf(Uint8Array) }),
      }),
    )
    calls.set(image.id, { ...calls.get(image.id)!, status: 'succeeded' })
    const landed = (await thread(app)).find((each) => each.id === image.id)
    expect(landed).toMatchObject({
      status: 'landed',
      picturePath: `/playground/api/images/${image.id}/picture`,
    })

    const form = new FormData()
    form.set('file', new File([PICTURE], 'composite.webp', { type: 'image/webp' }))
    const composited = await app.request(
      `/images/${image.id}/composite`,
      { method: 'POST', body: form },
      env(),
    )
    expect(composited.status).toBe(200)
    expect((await thread(app)).find((each) => each.id === image.id)).toMatchObject({
      status: 'done',
    })
    const again = await app.request(
      `/images/${image.id}/composite`,
      { method: 'POST', body: form },
      env(),
    )
    expect(again.status).toBe(409)
  })

  it('refuses an edit without a role, a shape or a mask', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    expect((await edit(app, parent.id, { prompt: 'make it nicer' })).status).toBe(400)
    const form = new FormData()
    form.set('edit', JSON.stringify({ prompt: 'remove the cup', role: 'remove', shape }))
    expect(
      (await app.request(`/images/${parent.id}/edit`, { method: 'POST', body: form }, env()))
        .status,
    ).toBe(400)
  })
})
