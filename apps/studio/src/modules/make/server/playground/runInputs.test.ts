// Rules: information-architecture.md (Library): the picture a 3D model was made from is its maker's alone.
// generation-queue.md (Run inputs): its worker fetches it from the address its task names, while the job is in flight.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pngHeader } from '../../../../shared/kernel/testing'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
} from '../../../../test/worker/studioWorker'

const PICTURE = new Uint8Array([...pngHeader(640, 480), 1])
const ASSETS = '/api/v1/generation/assets'

let worker: StudioWorker
let maker: string
let other: string
let id: string
let address: string

const run = (sql: string, ...values: unknown[]) =>
  worker.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const statusAt = async (path: string) => (await worker.request(path)).status

const requeue = (jobId: string, cookie: string) =>
  worker.request('/api/v1/generation/jobs/create', {
    method: 'POST',
    cookie,
    body: JSON.stringify({
      id: jobId,
      projectId: '__prototype__',
      model: 'trellis2-ultrashape',
      task: { kind: 'mesh', imageUrl: 'https://example.test/a.png', seed: 1, ext: 'glb' },
    }),
  })

beforeAll(async () => {
  worker = await startStudioWorker()
  other = await worker.signIn(OWNER_EMAIL)
  await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: other,
    body: JSON.stringify({ email: 'maker@studio.test', role: 'member' }),
  })
  maker = await worker.signIn('maker@studio.test')
  const form = new FormData()
  form.set('file', new File([PICTURE], 'mine.png'))
  form.set('modelId', 'trellis2-ultrashape')
  const made = await worker.request('/api/v1/playground/meshes', {
    method: 'POST',
    cookie: maker,
    body: form,
  })
  id = (await made.json<{ mesh: { id: string } }>()).mesh.id
  const job = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ task: string }>()
  const { imageUrl } = JSON.parse(job?.task ?? '{}') as { imageUrl: string }
  address = imageUrl.slice(TEST_ORIGIN.length)
})

afterAll(() => worker.dispose())

describe('the picture a 3D model is made from', () => {
  it('is served to the worker its job names it to, while the job is in flight', async () => {
    const input = await worker.request(address)
    expect(input.status).toBe(200)
    expect(new Uint8Array(await input.arrayBuffer())).toEqual(PICTURE)
  })

  it('is not found from the run’s id, in flight or done, on either route', async () => {
    const derived = [
      `/api/v1/playground/run-input/${id}/picture`,
      `${ASSETS}/__prototype__/run-inputs/${id}-picture`,
    ]
    for (const path of derived) expect(await statusAt(path)).toBe(404)
    const { objects } = await worker.env.STUDIO_ASSETS.list({ prefix: '__prototype__/run-inputs/' })
    expect(objects).toHaveLength(1)
    expect(await statusAt(`${ASSETS}/${objects[0]?.key}`)).toBe(404)

    await run("UPDATE graphicsJobs SET status = 'done', resultExt = 'glb' WHERE id = ?", id)
    for (const path of [...derived, address]) expect(await statusAt(path)).toBe(404)
  })

  it('stays its maker’s when somebody queues the run’s id again', async () => {
    const legacy = 'mesh-without-a-key'
    await worker.env.STUDIO_ASSETS.put(`__prototype__/run-inputs/${legacy}-picture`, PICTURE)
    await run(
      `INSERT INTO graphicsJobs (id, gameId, status, model, kind, task)
       VALUES (?, '__prototype__', 'queued', 'trellis2-ultrashape', 'mesh', '{}')`,
      legacy,
    )
    const unkeyed = `/api/v1/playground/run-input/${legacy}/picture`
    expect(await statusAt(unkeyed)).toBe(200)

    for (const each of [id, legacy]) expect((await requeue(each, other)).status).toBe(201)

    expect(await statusAt(`/api/v1/playground/run-input/${id}/picture`)).toBe(404)
    expect(await statusAt(unkeyed)).toBe(404)
  })
})
