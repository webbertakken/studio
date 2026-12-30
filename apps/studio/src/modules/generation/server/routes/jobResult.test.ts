// Rules: generation-queue.md (Completion) and public-api.md (Asset files): a worker's result is held to what every asset is.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { wavOf, webpOf } from '../../../../server/test/mediaBytes'
import {
  registeredWorker,
  WORKER_WIRE,
  type WorkerCredentials,
} from '../../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'

let studio: StudioWorker
let owner: string
let machine: WorkerCredentials

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  machine = await registeredWorker(studio, 'bb-c9')
})

afterAll(() => studio.dispose())

const claimedJob = (id: string, kind: string, project: string) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, kind, status, claimedBy) VALUES (?, ?, ?, 'claimed', ?)`,
  )
    .bind(id, project, kind, machine.workerId)
    .run()

const complete = async (
  id: string,
  kind: string,
  ext: string,
  data: ArrayBuffer | string,
  project = 'adhoc',
) => {
  await claimedJob(id, kind, project)
  const body = new FormData()
  body.set('image', new File([data], 'result', { type: 'text/html' }))
  body.set('ext', ext)
  return studio.request(
    `${WORKER_WIRE}/workers/${machine.workerId}/jobs/${encodeURIComponent(id)}/complete`,
    { method: 'POST', body, headers: { authorization: `Bearer ${machine.authToken}` } },
  )
}

const typeOf = async (key: string) =>
  (await studio.env.STUDIO_ASSETS.head(key))?.httpMetadata?.contentType

describe('a finished job’s file', () => {
  const filesOf = async (folder: string) => {
    const { objects } = await studio.env.STUDIO_ASSETS.list({ prefix: `${folder}/` })
    return objects.map(({ key }) => key.slice(folder.length + 1)).toSorted()
  }

  it('is kept as the medium it is', async () => {
    const response = await complete('picture-1', 'image', 'webp', webpOf())

    expect(response.status).toBe(200)
    expect(await typeOf('adhoc/image/picture-1/latest.webp')).toBe('image/webp')
  })

  it('is kept with its versions, so that an asset made again can go back', async () => {
    await complete('picture-2', 'image', 'webp', webpOf())

    expect(await filesOf('adhoc/image/picture-2')).toEqual(['_meta.json', 'latest.webp', 'v1.webp'])
  })

  it('is one file when it is a sound for Audition, which keeps its own of what it takes', async () => {
    const response = await complete('sound-1', 'sound', 'wav', wavOf(), 'audition')

    expect(response.status).toBe(200)
    expect(await filesOf('audition/sound/sound-1')).toEqual(['latest.wav'])
    expect(await typeOf('audition/sound/sound-1/latest.wav')).toBe('audio/wav')
  })

  it('is kept as opaque bytes when it is the drawing of an svg job', async () => {
    const response = await complete('drawing-1', 'svg', 'svg', DRAWING)

    expect(response.status).toBe(200)
    expect(await typeOf('adhoc/svg/drawing-1/latest.svg')).toBe('application/octet-stream')
  })

  it.each([
    ['a drawing from another job', 'image', 'svg', DRAWING, 415],
    ['a drawing that is not passive', 'svg', 'svg', '<svg><script/></svg>', 415],
    ['a page', 'image', 'html', '<p>', 415],
    ['bytes that are not what they are called', 'image', 'webp', '<p>', 415],
  ])('is refused when it is %s', async (what, kind, ext, data, status) => {
    const response = await complete(what.replaceAll(' ', '-'), kind, ext, data)

    expect(response.status).toBe(status)
  })

  it('is refused when its job is named into another folder', async () => {
    const response = await complete('other/image/hill', 'image', 'webp', webpOf())

    expect(response.status).toBe(400)
  })
})

describe('queueing a job', () => {
  it.each([{ projectId: 'other/image' }, { id: 'image/hill' }])(
    'is refused when its asset would leave its folder: %o',
    async (named) => {
      const response = await studio.request('/api/v1/generation/jobs/create', {
        method: 'POST',
        cookie: owner,
        body: JSON.stringify({
          model: 'z-image-turbo-q4_k_m.gguf',
          task: { kind: 'image', prompt: 'a hill', width: 64, height: 64, ext: 'webp' },
          ...named,
        }),
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'bad_asset' })
    },
  )
})
