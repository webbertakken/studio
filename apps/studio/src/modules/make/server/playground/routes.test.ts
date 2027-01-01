import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as StorageModule from '../../../../server/storage'
import {
  pngHeader,
  anyInstanceOf,
  closeTo,
  objectContaining,
  stringContaining,
  aPlayerUid,
  decodeValue,
} from '../../../../shared/kernel/testing'
import { PLAYGROUND_PROJECT_ID } from '../../../../shared/types/playground'

vi.mock('../../../../server/storage', async () => {
  const actual = await vi.importActual<typeof StorageModule>('../../../../server/storage')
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
        },
      ) => {
        bucket.objects.set(`${input.game}/${input.type}/${input.name}/latest.${input.ext}`, {
          bytes: new Uint8Array(input.data),
          contentType: `image/${input.ext}`,
        })
        return { version: 1, versionedKey: 'k', latestKey: 'l' }
      },
    ),
  }
})

import { migratedTestDatabase } from '../../../../server/test/testD1'
import type { StudioActor } from '../../../../shared/agentAccess'
import type { HostedCall } from '../../../../shared/hosted/calls'
import type { Role } from '../../../../shared/roles'
import { PlaygroundAnswer } from '../../../../shared/types/playground'
import { PICTURE_SCHEMA } from '../../../../test/pictureParameters'
import type { LocalJob, RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { PlaygroundRepository, type StoredPlaygroundImage } from './repository'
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

const makeApp = (role: Role = 'owner') =>
  new Hono<PlaygroundApp>()
    .use('/*', async (c, next) => {
      c.set('playgroundRepository', repository)
      c.set('runRoleDeps', dependencies)
      c.set('now', () => `2026-10-07T12:00:0${ids}.000Z`)
      c.set('newId', () => `img-${(ids += 1)}`)
      c.set('uid', WEBBER.uid)
      c.set('app', null)
      c.set('actor', WEBBER)
      c.set('role', role)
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
  const local = new Map<string, LocalJob>()
  dependencies = {
    // The global defaults the studio runs today: a hosted Change and Generate, a local Remove.
    roles: {
      defaults: async () => ({ remove: 'lama', change: 'flux-3', generate: 'z-image-turbo' }),
      overrides: async () => [],
    },
    enqueueLocal: vi.fn<RunRoleDependencies['enqueueLocal']>(async (input) => {
      local.set(input.jobId, {
        status: 'queued',
        lastError: null,
        gameId: input.gameId,
        maker: 'member:webber',
      })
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
    parameterSchemaOf: async (registryModelId) =>
      registryModelId === 'lama-removal' ? [] : PICTURE_SCHEMA,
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
    expect(image.picturePath).toBe(`/api/v1/playground/images/${image.id}/picture`)
    const served = await app.request(
      (image.picturePath ?? '').replace('/api/v1/playground', ''),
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
      objectContaining({ gameId: PLAYGROUND_PROJECT_ID }),
    )

    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PLAYGROUND_PROJECT_ID,
      maker: 'member:webber',
    })
    const [settled] = await thread(app)
    expect(settled).toMatchObject({
      id: image.id,
      status: 'done',
      picturePath: `/api/v1/playground/images/${image.id}/picture`,
    })
  })

  it('follows its job when a failed local run is run again', async () => {
    const app = makeApp()
    const response = await post(app, '/images/generate', { prompt: 'a busy harbour at dawn' })
    const { image } = decodeValue(PlaygroundAnswer.image, await response.json())
    const job = (status: string, lastError: string | null = null) =>
      vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
        status,
        lastError,
        gameId: PLAYGROUND_PROJECT_ID,
        maker: 'member:webber',
      })
    job('failed', 'sd-cli crashed')
    expect((await thread(app))[0]).toMatchObject({ status: 'failed', error: 'sd-cli crashed' })
    job('queued')
    expect((await thread(app))[0]).toMatchObject({ id: image.id, status: 'pending', error: null })
    job('done')
    expect((await thread(app))[0]).toMatchObject({
      status: 'done',
      error: null,
      picturePath: `/api/v1/playground/images/${image.id}/picture`,
    })
  })

  it('says since when a machine has a run, and nothing while it waits for one', async () => {
    const app = makeApp()
    await post(app, '/images/generate', { prompt: 'a busy harbour at dawn' })
    const startedAt = '2026-10-07T12:01:00.000Z'
    const job = (status: string) =>
      vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
        status,
        lastError: null,
        gameId: PLAYGROUND_PROJECT_ID,
        maker: 'member:webber',
        startedAt,
      })
    // A job that waits for its next try still tells when its last one began.
    job('queued')
    expect((await thread(app))[0]).toMatchObject({ status: 'pending', startedAt: null })
    job('running')
    expect((await thread(app))[0]).toMatchObject({ status: 'pending', startedAt })
    job('done')
    expect((await thread(app))[0]).toMatchObject({ status: 'done', startedAt: null })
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
    bucket.objects.set(`${PLAYGROUND_PROJECT_ID}/image/${image.id}/latest.png`, {
      bytes: new Uint8Array([...pngHeader(1200, 896), 1]),
      contentType: 'image/png',
    })
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PLAYGROUND_PROJECT_ID,
      maker: 'member:webber',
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

  it('asks a failed hosted picture of its provider once more, in the same place', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const asked = await post(app, `/images/${parent.id}/iterate`, { prompt: 'make it stormy' })
    const { image } = decodeValue(PlaygroundAnswer.image, await asked.json())
    const again = () => post(app, `/images/${image.id}/again`, {})
    expect((await again()).status).toBe(409)

    calls.set(image.id, { ...calls.get(image.id)!, status: 'failed', error: 'unavailable' })
    await thread(app)
    const response = await again()
    expect(response.status).toBe(202)
    expect(decodeValue(PlaygroundAnswer.image, await response.json()).image).toMatchObject({
      id: image.id,
      parentId: parent.id,
      status: 'pending',
      error: null,
    })
    expect(dependencies.gateway.submit).toHaveBeenCalledTimes(2)
    const [first, second] = vi.mocked(dependencies.gateway.submit).mock.calls.map(([call]) => call)
    expect(second).toMatchObject({
      modelId: first?.modelId,
      mode: first?.mode,
      request: { instruction: 'make it stormy' },
      pictures: first?.pictures,
    })

    calls.set(second!.id, { ...calls.get(second!.id)!, status: 'succeeded' })
    expect(await thread(app)).toHaveLength(2)
    expect((await thread(app)).find((each) => each.id === image.id)).toMatchObject({
      status: 'done',
      picturePath: `/api/v1/playground/images/${image.id}/picture`,
    })
  })

  it('keeps the failure when its provider refuses the second time', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const asked = await post(app, `/images/${parent.id}/iterate`, { prompt: 'make it stormy' })
    const { image } = decodeValue(PlaygroundAnswer.image, await asked.json())
    calls.set(image.id, { ...calls.get(image.id)!, status: 'failed', error: 'unavailable' })
    await thread(app)
    vi.mocked(dependencies.gateway.submit).mockResolvedValueOnce({
      ok: false,
      reason: 'cap-reached',
      message: 'the monthly cap is reached',
      call: null,
    })
    const refused = await post(app, `/images/${image.id}/again`, {})
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: 'the monthly cap is reached' })
    expect((await thread(app)).find((each) => each.id === image.id)?.status).toBe('failed')
  })

  it("generates with the model's parameters asked, as its task's options", async () => {
    const app = makeApp()
    const response = await post(app, '/images/generate', {
      prompt: 'an owl',
      parameters: { steps: 20, cfg_scale: 3.5 },
    })
    expect(response.status).toBe(202)
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({ task: objectContaining({ options: { steps: 20, cfg_scale: 3.5 } }) }),
    )
  })

  it('refuses parameters that are not values by key, or that the model does not take', async () => {
    const app = makeApp()
    const malformed = await post(app, '/images/generate', { prompt: 'an owl', parameters: [20] })
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toEqual({ error: 'parameters are values by key' })
    const unfit = await post(app, '/images/generate', {
      prompt: 'an owl',
      parameters: { steps: 500 },
    })
    expect(unfit.status).toBe(409)
    expect(await unfit.json()).toMatchObject({
      error: 'Steps (steps) is a whole number from 1 to 150, not 500',
    })
    expect(await thread(app)).toEqual([])
  })

  it('refuses parameters on a hosted change: its provider sets its own', async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const response = await post(app, `/images/${parent.id}/iterate`, {
      prompt: 'make the sky stormy',
      parameters: { steps: 4 },
    })
    expect(response.status).toBe(409)
    expect(dependencies.gateway.submit).not.toHaveBeenCalled()
  })

  it('says why a run did not start, and records nothing', async () => {
    const app = makeApp()
    const response = await post(app, '/images/generate', { prompt: 'x', modelId: 'lama' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ reason: 'wrong-mode' })
    expect(await thread(app)).toEqual([])
  })
})

describe('a part of the thread', () => {
  /** A picture made at minute `minute`, in `webber`'s thread unless told otherwise. */
  const made = (id: string, minute: number, as: Partial<StoredPlaygroundImage> = {}) =>
    repository.add({
      id,
      uid: WEBBER.uid,
      parentId: null,
      origin: 'generate',
      prompt: id,
      role: 'generate',
      modelId: 'z-image-turbo',
      route: 'local',
      runId: id,
      status: 'done',
      error: null,
      assetKey: `${PLAYGROUND_PROJECT_ID}/image/${id}`,
      width: 1184,
      height: 880,
      estimateMicroUsd: 0,
      shape: null,
      createdAt: `2026-10-07T12:${String(minute).padStart(2, '0')}:00.000Z`,
      ...as,
    })
  const part = async (query: string) => {
    const response = await makeApp().request(`/images?${query}`, {}, env())
    const { images } = decodeValue(PlaygroundAnswer.images, await response.json())
    return images.map((image) => image.id)
  }

  it('answers one picture, settled when its run ended', async () => {
    const app = makeApp()
    const started = await post(app, '/images/generate', { prompt: 'an owl' })
    const { image } = decodeValue(PlaygroundAnswer.image, await started.json())
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PLAYGROUND_PROJECT_ID,
      maker: 'member:webber',
    })
    const response = await app.request(`/images/${image.id}`, {}, env())
    expect(decodeValue(PlaygroundAnswer.image, await response.json()).image).toMatchObject({
      id: image.id,
      status: 'done',
    })
  })

  it("says not found for a picture that is none, or another member's", async () => {
    await made('hers', 1, { uid: aPlayerUid('ada') })
    const app = makeApp()
    expect((await app.request('/images/none', {}, env())).status).toBe(404)
    expect((await app.request('/images/hers', {}, env())).status).toBe(404)
  })

  it('answers the newest pictures, each with its whole work, oldest first', async () => {
    await made('root', 1)
    await made('old', 2)
    await made('first-change', 3, { parentId: 'root' })
    await made('other-change', 4, { parentId: 'root' })
    await made('new', 5)
    await made('last-change', 6, { parentId: 'first-change' })
    expect(await part('newest=1')).toEqual(['root', 'first-change', 'other-change', 'last-change'])
    expect(await part('newest=2')).toEqual([
      'root',
      'first-change',
      'other-change',
      'new',
      'last-change',
    ])
  })

  it('always holds what is not done, and the picture asked for, with their works', async () => {
    await made('parent', 1)
    await made('failed', 2, { parentId: 'parent', status: 'failed', route: 'hosted' })
    await made('landed', 3, { status: 'landed', origin: 'edit' })
    await made('chosen', 4)
    await made('version', 5, { parentId: 'chosen' })
    await made('old', 6)
    await made('new', 7)
    expect(await part('newest=1')).toEqual(['parent', 'failed', 'landed', 'new'])
    expect(await part('newest=1&with=chosen')).toEqual([
      'parent',
      'failed',
      'landed',
      'chosen',
      'version',
      'new',
    ])
    expect(await part('newest=1&with=gone')).toEqual(['parent', 'failed', 'landed', 'new'])
  })

  it("never holds another member's picture, asked for or not", async () => {
    await made('mine', 1)
    await made('hers', 2, { uid: aPlayerUid('ada') })
    await made('her-run', 3, { uid: aPlayerUid('ada'), status: 'pending' })
    expect(await part('newest=5&with=hers')).toEqual(['mine'])
  })

  it('refuses a number of pictures it cannot answer', async () => {
    for (const newest of ['0', '-1', '1.5', 'all', '501'])
      expect((await makeApp().request(`/images?newest=${newest}`, {}, env())).status).toBe(400)
  })
})

describe('the run input route', () => {
  it('serves a local run its input only while its job is in flight', async () => {
    const app = makeApp()
    const file = `picture-${'0a'.repeat(16)}`
    bucket.objects.set(`${PLAYGROUND_PROJECT_ID}/run-inputs/run-9-${file}`, {
      bytes: PICTURE,
      contentType: 'image/png',
    })
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'claimed',
      lastError: null,
      gameId: PLAYGROUND_PROJECT_ID,
      maker: 'member:webber',
    })
    expect((await app.request(`/run-input/run-9/${file}`, {}, env())).status).toBe(200)
    vi.mocked(dependencies.readLocalJob).mockResolvedValueOnce({
      status: 'done',
      lastError: null,
      gameId: PLAYGROUND_PROJECT_ID,
      maker: 'member:webber',
    })
    expect((await app.request(`/run-input/run-9/${file}`, {}, env())).status).toBe(404)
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

  it("edits on a local model with its parameters asked, and refuses a model's parameters on one that takes none", async () => {
    const app = makeApp()
    const { image: parent } = await upload(app)
    const changed = await edit(app, parent.id, {
      prompt: 'change the mug to blue',
      role: 'change',
      modelId: 'qwen-image-edit-2511',
      parameters: { sampling_method: 'euler' },
    })
    expect(changed.status).toBe(202)
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({
        model: 'qwen-image-edit-2511',
        task: objectContaining({ options: { sampling_method: 'euler' } }),
      }),
    )
    const removed = await edit(app, parent.id, {
      prompt: 'remove the mug',
      role: 'remove',
      parameters: { steps: 4 },
    })
    expect(removed.status).toBe(409)
    expect(await removed.json()).toMatchObject({ error: stringContaining('it takes none') })
    const malformed = await edit(app, parent.id, {
      prompt: 'change the mug to blue',
      role: 'change',
      parameters: 'steps=4',
    })
    expect(malformed.status).toBe(400)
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
      picturePath: `/api/v1/playground/images/${image.id}/picture`,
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
})
