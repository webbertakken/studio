// Rules: generation-queue.md (Resolved failures): every way a job is queued again opens its failure.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { enqueueGraphicsJob } from './enqueue'

const JOBS = '/api/v1/generation/jobs'
const MODEL = 'z-image-turbo-q4_k_m.gguf'

let worker: StudioWorker
let cookie: string

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

describe('enqueueGraphicsJob', () => {
  it('opens a resolved failure of the same id again', async () => {
    const created = await worker.request(`${JOBS}/create`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({
        projectId: 'runs',
        model: MODEL,
        task: { kind: 'image', prompt: 'a' },
      }),
    })
    const { id } = await created.json<{ id: string }>()
    await worker.request(`${JOBS}/${id}/cancel`, { method: 'POST', cookie })
    await worker.request(`${JOBS}/resolve`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({ ids: [id], reason: 'fixed' }),
    })

    await enqueueGraphicsJob(worker.env, {
      jobId: id,
      gameId: 'runs',
      model: MODEL,
      prompt: 'a',
      task: { kind: 'image', prompt: 'a' },
    })

    const listed = await worker.request(`${JOBS}/all?project=runs`, { cookie })
    const { jobs } = await listed.json<{ jobs: { id: string; resolvedAt: string | null }[] }>()
    expect(jobs).toMatchObject([{ id, resolvedAt: null }])
  })
})
