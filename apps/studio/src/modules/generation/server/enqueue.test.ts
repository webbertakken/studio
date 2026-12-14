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

describe("a job's model options", () => {
  const taskOf = async (id: string) => {
    const row = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
      .bind(id)
      .first<{ task: string }>()
    return JSON.parse(row?.task ?? '{}') as Record<string, unknown>
  }
  const override = (key: string, value: unknown) =>
    worker.request(`/api/v1/generation/models/${MODEL}/parameters/${key}`, {
      method: 'PUT',
      cookie,
      body: JSON.stringify({ value }),
    })

  it("carries the team's overrides, the task's own options over them", async () => {
    await override('steps', 6)
    await override('scheduler', 'karras')
    try {
      await enqueueGraphicsJob(worker.env, {
        jobId: 'with-options',
        gameId: 'runs',
        model: MODEL,
        prompt: 'a',
        task: { kind: 'image', prompt: 'a', options: { steps: 10 } },
      })
      expect((await taskOf('with-options'))['options']).toEqual({ steps: 10, scheduler: 'karras' })
    } finally {
      await override('steps', null)
      await override('scheduler', null)
    }
  })

  it('adds no options without overrides', async () => {
    await enqueueGraphicsJob(worker.env, {
      jobId: 'without-options',
      gameId: 'runs',
      model: MODEL,
      prompt: 'a',
      task: { kind: 'image', prompt: 'a' },
    })
    expect(await taskOf('without-options')).toEqual({ kind: 'image', prompt: 'a' })
  })
})
