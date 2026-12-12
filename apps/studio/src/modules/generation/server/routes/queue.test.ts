// Rules: public-api.md (Shape, Jobs): a job is filed under its project.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const JOBS = '/api/v1/generation/jobs'
const MODEL = 'z-image-turbo-q4_k_m.gguf'

let worker: StudioWorker
let cookie: string

const create = (body: unknown) =>
  worker.request(`${JOBS}/create`, { method: 'POST', cookie, body: JSON.stringify(body) })

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

describe('the queue', () => {
  it('files a job under the project it names, and lists that project', async () => {
    const created = await create({
      projectId: 'poker',
      model: MODEL,
      task: { kind: 'image', prompt: 'a red chip' },
    })
    expect(created.status).toBe(201)
    const { id, assetName } = await created.json<{ id: string; assetName: string }>()
    expect(assetName).toBe(`poker/image/${id}`)
    const listed = await worker.request(`${JOBS}/all?project=poker`, { cookie })
    const { jobs } = await listed.json<{ jobs: { id: string }[] }>()
    expect(jobs.map((job) => job.id)).toEqual([id])
  })

  it('files a job without a project as ad hoc', async () => {
    const created = await create({ model: MODEL, task: { kind: 'image', prompt: 'a blue chip' } })
    expect(await created.json()).toMatchObject({ gameId: 'adhoc' })
  })

  it('refuses a model the registry does not hold', async () => {
    const created = await create({ model: 'nope', task: { kind: 'image', prompt: 'x' } })
    expect(created.status).toBe(400)
  })
})
