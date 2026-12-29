// Rules: generation-queue.md (Resolved failures): every way a job is queued again opens its failure.
// models-and-profiles.md ("Parameters"): a job carries its caller's own overrides over the team's, the asked over both.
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
let ownerId: string

const taskOf = async (id: string) => {
  const row = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ task: string }>()
  return JSON.parse(row?.task ?? '{}') as Record<string, unknown>
}

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
  ownerId = (await (await worker.request('/api/v1/me', { cookie })).json<{ id: string }>()).id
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

    await enqueueGraphicsJob(
      worker.env,
      {
        jobId: id,
        gameId: 'runs',
        model: MODEL,
        prompt: 'a',
        task: { kind: 'image', prompt: 'a' },
      },
      { kind: 'member', id: ownerId },
    )

    const listed = await worker.request(`${JOBS}/all?project=runs`, { cookie })
    const { jobs } = await listed.json<{ jobs: { id: string; resolvedAt: string | null }[] }>()
    expect(jobs).toMatchObject([{ id, resolvedAt: null }])
  })

  it('goes behind the jobs that wait when it is queued anew', async () => {
    const image = (jobId: string) =>
      enqueueGraphicsJob(
        worker.env,
        {
          jobId,
          gameId: 'line',
          model: MODEL,
          prompt: 'a',
          task: { kind: 'image', prompt: 'a' },
        },
        { kind: 'member', id: ownerId },
      )
    const waitsSince = (id: string, queuedAt: string) =>
      worker.env.STUDIO_DB.prepare('UPDATE graphicsJobs SET queuedAt = ? WHERE id = ?')
        .bind(queuedAt, id)
        .run()
    await image('again')
    await image('waiting')
    await waitsSince('again', '2026-01-01T00:00:00.000Z')
    await waitsSince('waiting', '2026-01-01T00:01:00.000Z')

    await image('again')

    const { results } = await worker.env.STUDIO_DB.prepare(
      "SELECT id, updatedAt FROM graphicsJobs WHERE gameId = 'line' ORDER BY queuedAt",
    ).all<{ id: string; updatedAt: string }>()
    expect(results.map((job) => job.id)).toEqual(['waiting', 'again'])
    // One way of writing time, so the lists that sort by it as text keep their order.
    for (const { updatedAt } of results) expect(updatedAt).toBe(new Date(updatedAt).toISOString())
  })
})

describe("a job's model options", () => {
  const override = (key: string, value: unknown, holder = 'mine') =>
    worker.request(`/api/v1/generation/models/${MODEL}/parameters/${key}`, {
      method: 'PUT',
      cookie,
      body: JSON.stringify({ value, for: holder }),
    })
  const picture = (jobId: string, options?: Record<string, unknown>) => ({
    jobId,
    gameId: 'runs',
    model: MODEL,
    prompt: 'a',
    task: { kind: 'image' as const, prompt: 'a', ...(options === undefined ? {} : { options }) },
  })
  const optionsOf = async (jobId: string) => (await taskOf(jobId))['options']

  beforeAll(async () => {
    await worker.env.STUDIO_DB.prepare(
      `INSERT INTO connectedApp (id, origin, manifest, status, approvedScopes, addedBy, addedAt, readAt)
       VALUES ('minis', 'https://studio-app.minis.gg', '{}', 'approved', '[]', ?, 0, 0)`,
    )
      .bind(ownerId)
      .run()
    const set = [
      await override('steps', 6, 'team'),
      await override('scheduler', 'karras', 'team'),
      await override('steps', 12),
      await override('sampling_method', 'heun', 'app:minis'),
    ]
    const refused = set.filter((response) => response.status !== 200)
    if (refused.length > 0) throw new Error(`${refused.length} overrides were refused`)
  })

  afterAll(async () => {
    await worker.env.STUDIO_DB.prepare('DELETE FROM modelParameterOverride').run()
  })

  it("carries the member's own overrides over the team's, the task's own options over both", async () => {
    await enqueueGraphicsJob(worker.env, picture('mine'), { kind: 'member', id: ownerId })
    expect(await optionsOf('mine')).toEqual({ steps: 12, scheduler: 'karras' })
    await enqueueGraphicsJob(worker.env, picture('asked', { steps: 10 }), {
      kind: 'member',
      id: ownerId,
    })
    expect(await optionsOf('asked')).toEqual({ steps: 10, scheduler: 'karras' })
  })

  it("carries only the team's for a member without overrides of their own", async () => {
    await enqueueGraphicsJob(worker.env, picture('theirs'), { kind: 'member', id: 'someone' })
    expect(await optionsOf('theirs')).toEqual({ steps: 6, scheduler: 'karras' })
  })

  it("carries an app's own overrides instead of its member's", async () => {
    await enqueueGraphicsJob(worker.env, picture('app'), { kind: 'app', id: 'minis' })
    expect(await optionsOf('app')).toEqual({
      steps: 6,
      scheduler: 'karras',
      sampling_method: 'heun',
    })
  })

  it("lays the caller's defaults under a job created through the API", async () => {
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
    expect(await optionsOf(id)).toEqual({ steps: 12, scheduler: 'karras' })
  })
})

describe('a job without overrides', () => {
  it('adds no options', async () => {
    await enqueueGraphicsJob(
      worker.env,
      {
        jobId: 'without-options',
        gameId: 'runs',
        model: MODEL,
        prompt: 'a',
        task: { kind: 'image', prompt: 'a' },
      },
      { kind: 'member', id: ownerId },
    )
    expect(await taskOf('without-options')).toEqual({ kind: 'image', prompt: 'a' })
  })
})

describe('the notification of a queued job', () => {
  it("says the job's kind and its model's source, which decide the workers it may be offered to", async () => {
    const notified: Record<string, unknown>[] = []
    const dispatcher = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (_url: string, init: { body: string }) => {
          notified.push(JSON.parse(init.body) as Record<string, unknown>)
          return new Response(null, { status: 204 })
        },
      }),
    }

    await enqueueGraphicsJob(
      {
        STUDIO_DB: worker.env.STUDIO_DB,
        WORKER_CONNECTIONS: dispatcher as unknown as DurableObjectNamespace,
      },
      {
        jobId: 'a-mesh',
        gameId: 'runs',
        model: 'trellis2-ultrashape',
        prompt: '',
        task: { kind: 'mesh', imageUrl: 'https://studio.test/picture.png', seed: 7, ext: 'glb' },
      },
      { kind: 'member', id: ownerId },
    )

    const [{ modelSource, ...job } = {}, ...others] = notified
    expect(others).toEqual([])
    expect(job).toEqual({
      jobId: 'a-mesh',
      gameId: 'runs',
      model: 'trellis2-ultrashape',
      vramGbEstimate: 11.5,
      kind: 'mesh',
      taskInput: null,
    })
    expect(modelSource).toContain('"engine":"torch"')
  })
})
