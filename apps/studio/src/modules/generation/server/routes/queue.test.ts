// Rules: public-api.md (Shape, Jobs): a job is filed under its project. generation-queue.md
// (Resolved failures): a failed job marked resolved keeps who, when and why, and leaves the list.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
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

  it('refuses a picture larger than any machine makes, and queues nothing', async () => {
    const id = 'far-too-wide'
    const created = await create({
      id,
      model: MODEL,
      task: { kind: 'image', prompt: 'a blue chip', width: 100_000, height: 64 },
    })
    expect(created.status).toBe(400)
    expect(await created.text()).toContain('8192 pixels')
    const read = await worker.request(`/api/v1/generation/jobs/${id}`, { cookie })
    expect(read.status).toBe(404)
  })

  it('refuses a model the registry does not hold', async () => {
    const created = await create({ model: 'nope', task: { kind: 'image', prompt: 'x' } })
    expect(created.status).toBe(400)
  })
})

describe('reading the queue a page at a time', () => {
  const queued = async (project: string, prompt: string) =>
    (
      await (
        await create({ projectId: project, model: MODEL, task: { kind: 'image', prompt } })
      ).json<{ id: string }>()
    ).id

  it('answers a page and what follows it, each job once', async () => {
    const ids = [await queued('paged', 'a'), await queued('paged', 'b'), await queued('paged', 'c')]

    const first = await listed('project=paged&limit=2')
    const second = await listed('project=paged&limit=2&offset=2')

    expect(first).toHaveLength(2)
    expect(second).toHaveLength(1)
    expect([...first, ...second].map((job) => job.id).toSorted()).toEqual(ids.toSorted())
  })

  it('lists several states at once', async () => {
    const waiting = await queued('states', 'a')
    const failed = await failedJob('states')

    expect((await listed('project=states&status=queued,pending')).map((job) => job.id)).toEqual([
      waiting,
    ])
    expect(await listed('project=states&status=queued,failed')).toHaveLength(2)
    expect((await listed('project=states&status=failed'))[0]?.id).toBe(failed)
  })

  it.each(['limit=0', 'limit=501', 'limit=ten', 'offset=-1'])('refuses %s', async (query) => {
    const answer = await worker.request(`${JOBS}/all?${query}`, { cookie })
    expect(answer.status).toBe(400)
  })

  it('counts every job by project, state and last machine, resolved failures only when asked', async () => {
    await queued('counted', 'a')
    await queued('counted', 'b')
    const resolved = await failedJob('counted')
    await resolve({ ids: [resolved], reason: 'no fault' })
    const counts = async (query: string) =>
      (
        await (
          await worker.request(`${JOBS}/counts?project=counted${query}`, { cookie })
        ).json<{ counts: unknown[] }>()
      ).counts

    const open = { gameId: 'counted', status: 'queued', lastWorkerId: null, jobs: 2 }
    const failed = { gameId: 'counted', status: 'failed', lastWorkerId: null, jobs: 1 }
    expect(await counts('')).toEqual([open])
    expect(await counts('&resolved=include')).toEqual(expect.arrayContaining([open, failed]))
    expect((await worker.request(`${JOBS}/counts?resolved=all`, { cookie })).status).toBe(400)
  })
})

type ListedJob = {
  id: string
  status: string
  resolvedAt: string | null
  resolvedBy: string | null
  resolution: string | null
}

const listed = async (query: string): Promise<ListedJob[]> => {
  const response = await worker.request(`${JOBS}/all?${query}`, { cookie })
  return (await response.json<{ jobs: ListedJob[] }>()).jobs
}

const failedJob = async (project: string): Promise<string> => {
  const created = await create({
    projectId: project,
    model: MODEL,
    task: { kind: 'image', prompt: 'a chip' },
  })
  const { id } = await created.json<{ id: string }>()
  await worker.request(`${JOBS}/${id}/cancel`, { method: 'POST', cookie })
  return id
}

const resolve = (body: unknown) =>
  worker.request(`${JOBS}/resolve`, { method: 'POST', cookie, body: JSON.stringify(body) })

describe('resolved failures', () => {
  it('marks a failed job resolved with who, when and why, and hides it from the list', async () => {
    const id = await failedJob('resolving')

    const answer = await resolve({ ids: [id], reason: 'superseded by a newer run' })

    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ resolved: [id], unchanged: [] })
    expect(await listed('project=resolving')).toEqual([])
    const [job] = await listed('project=resolving&resolved=only')
    expect(job).toMatchObject({ id, status: 'failed', resolution: 'superseded by a newer run' })
    expect(job?.resolvedBy).toContain('owner')
    expect(Date.parse(job?.resolvedAt ?? '')).not.toBeNaN()
  })

  it('lists resolved and open failures together when asked', async () => {
    const resolved = await failedJob('mixed')
    const open = await failedJob('mixed')
    await resolve({ ids: [resolved], reason: 'fixed' })

    const jobs = await listed('project=mixed&resolved=include')

    expect(jobs.map((job) => job.id).toSorted()).toEqual([resolved, open].toSorted())
  })

  it('leaves a job that has not failed, or is already resolved, unchanged', async () => {
    const created = await create({
      projectId: 'busy',
      model: MODEL,
      task: { kind: 'image', prompt: 'a queued chip' },
    })
    const { id: queued } = await created.json<{ id: string }>()
    const failed = await failedJob('busy')
    await resolve({ ids: [failed], reason: 'first' })

    const answer = await resolve({ ids: [queued, failed, 'no-such-job'], reason: 'second' })

    expect(await answer.json()).toEqual({
      resolved: [],
      unchanged: [queued, failed, 'no-such-job'],
    })
    const [job] = await listed('project=busy&resolved=only')
    expect(job?.resolution).toBe('first')
  })

  it('refuses a resolution without a reason or without jobs', async () => {
    const id = await failedJob('refused')

    expect((await resolve({ ids: [id], reason: '  ' })).status).toBe(400)
    expect((await resolve({ ids: [], reason: 'fixed' })).status).toBe(400)
    expect(await listed('project=refused')).toHaveLength(1)
  })

  it('opens a resolved failure again when it is retried or queued anew', async () => {
    const retried = await failedJob('again')
    const requeued = await failedJob('again')
    await resolve({ ids: [retried, requeued], reason: 'fixed' })

    await worker.request(`${JOBS}/${retried}/retry`, { method: 'POST', cookie })
    await create({
      id: requeued,
      projectId: 'again',
      model: MODEL,
      task: { kind: 'image', prompt: 'a chip' },
    })

    const jobs = await listed('project=again')
    expect(jobs.map((job) => job.id).toSorted()).toEqual([retried, requeued].toSorted())
    for (const job of jobs) {
      expect(job).toMatchObject({ resolvedAt: null, resolvedBy: null, resolution: null })
    }
  })
})

describe('retry', () => {
  it('forgets the machines that went away with the job', async () => {
    await worker.env.STUDIO_DB.prepare(
      `INSERT INTO graphicsJobs (id, gameId, status, model, kind, task, modelSource, losses)
       VALUES ('lost-twice', 'poker', 'failed', ?, 'image', '{"kind":"image","prompt":"x"}', '{}', 2)`,
    )
      .bind(MODEL)
      .run()

    await worker.request(`${JOBS}/lost-twice/retry`, { method: 'POST', cookie })

    const job = await worker.env.STUDIO_DB.prepare(
      "SELECT status, losses FROM graphicsJobs WHERE id = 'lost-twice'",
    ).first()
    expect(job).toEqual({ status: 'queued', losses: 0 })
  })

  it('puts the job last in line, as anything asked for now', async () => {
    const id = await failedJob('waited-long')
    await worker.env.STUDIO_DB.prepare('UPDATE graphicsJobs SET queuedAt = ? WHERE id = ?')
      .bind('2026-01-01T00:00:00.000Z', id)
      .run()

    await worker.request(`${JOBS}/${id}/retry`, { method: 'POST', cookie })

    const job = await worker.env.STUDIO_DB.prepare('SELECT queuedAt FROM graphicsJobs WHERE id = ?')
      .bind(id)
      .first<{ queuedAt: string }>()
    expect(job?.queuedAt).not.toBe('2026-01-01T00:00:00.000Z')
  })

  it("points a run's inputs at the studio's current origin", async () => {
    const id = 'f3a78c01-2595-42a7-8c4b-650c2a4ba1ae'
    const stale = `https://studio.minis.gg/playground/api/run-input/${id}/picture`
    await worker.env.STUDIO_DB.prepare(
      `INSERT INTO graphicsJobs (id, gameId, status, model, kind, task, modelSource, lastError)
       VALUES (?, '__prototype__', 'failed', 'unlimited-svg', 'svg', ?, '{}', 'x')`,
    )
      .bind(id, JSON.stringify({ kind: 'svg', imageUrl: stale, temperature: 0, ext: 'svg' }))
      .run()

    await worker.request(`${JOBS}/${id}/retry`, { method: 'POST', cookie })

    const queued = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
      .bind(id)
      .first<{ task: string }>()
    expect(JSON.parse(queued?.task ?? '')).toEqual({
      kind: 'svg',
      imageUrl: `${TEST_ORIGIN}/api/v1/playground/run-input/${id}/picture`,
      temperature: 0,
      ext: 'svg',
    })
  })
})
