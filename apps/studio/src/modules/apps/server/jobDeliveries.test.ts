// Rules: connected-apps.md (Destinations: job deliveries); public-api.md (Runs).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { stringContaining } from '../../../shared/kernel/testing'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { MANIFEST_PATH } from './manifest'

const ORIGIN = 'https://studio-app.minis.gg'
const ENDPOINT = `${ORIGIN}/deliveries/game-assets`
const realFetch = globalThis.fetch

let studio: StudioWorker
let owner: string
let received: string[]

const task = { kind: 'image', prompt: 'a golem of stone', width: 512, height: 512 }

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${ORIGIN}${MANIFEST_PATH}`)
      return Response.json({
        manifestVersion: 1,
        id: 'minis',
        name: 'Minis',
        origin: ORIGIN,
        icon: `${ORIGIN}/i.svg`,
        entries: [{ id: 'home', label: 'Home', path: '/' }],
        scopes: ['jobs:run'],
        destinations: [
          { id: 'game-assets', label: 'Game assets', kinds: ['image'], endpoint: ENDPOINT },
        ],
      })
    if (url === ENDPOINT) {
      received.push(typeof init?.body === 'string' ? init.body : '')
      return new Response('ok')
    }
    return realFetch(input, init)
  })
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  await studio.request('/api/v1/apps', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ origin: ORIGIN }),
  })
  await studio.request('/api/v1/apps/minis/approve', { method: 'POST', cookie: owner })
})

beforeEach(() => {
  received = []
})

afterAll(async () => {
  await studio.dispose()
  vi.unstubAllGlobals()
})

const createJob = (body: Record<string, unknown>) =>
  studio.request('/api/v1/generation/jobs/create', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify(body),
  })

const finish = async (jobId: string, asset: string) => {
  await studio.env.STUDIO_DB.prepare(`UPDATE graphicsJobs SET status = 'done' WHERE id = ?`)
    .bind(jobId)
    .run()
  await studio.env.STUDIO_ASSETS.put(`${asset}/latest.webp`, new Uint8Array([1, 2, 3]), {
    httpMetadata: { contentType: 'image/webp' },
  })
}

describe('job deliveries', () => {
  it('refuses a destination the app does not have', async () => {
    const response = await createJob({
      id: 'job-refused',
      projectId: 'gameOfElements',
      model: 'z-image-turbo-q4_k_m.gguf',
      task,
      deliverTo: { app: 'minis', destination: 'nowhere' },
    })
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('bad_deliver_to')
  })

  it('delivers a done job to the named destination once, on the read that sees it done', async () => {
    const created = await createJob({
      id: 'job-1',
      projectId: 'gameOfElements',
      assetName: 'gameOfElements/image/golem',
      model: 'z-image-turbo-q4_k_m.gguf',
      task,
      deliverTo: { app: 'minis', destination: 'game-assets' },
    })
    expect(created.status).toBe(201)
    await studio.request('/api/v1/generation/jobs/job-1', { cookie: owner })
    expect(received).toHaveLength(0)
    await finish('job-1', 'gameOfElements/image/golem')
    await studio.request('/api/v1/generation/jobs/job-1', { cookie: owner })
    await vi.waitFor(() => expect(received).toHaveLength(1))
    expect(JSON.parse(received[0] ?? '{}')).toMatchObject({
      destinationId: 'game-assets',
      asset: {
        key: 'gameOfElements/image/golem',
        project: 'gameOfElements',
        kind: 'image',
        name: 'golem',
      },
    })
    await studio.request('/api/v1/generation/jobs/job-1', { cookie: owner })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toHaveLength(1)
  })

  it('delivers a job queued again once more, when it is done again', async () => {
    const job = {
      id: 'job-again',
      projectId: 'gameOfElements',
      model: 'z-image-turbo-q4_k_m.gguf',
      task,
      deliverTo: { app: 'minis', destination: 'game-assets' },
    }
    await createJob(job)
    await finish('job-again', 'gameOfElements/image/job-again')
    await studio.request('/api/v1/generation/jobs/job-again', { cookie: owner })
    await vi.waitFor(() => expect(received).toHaveLength(1))
    expect((await createJob(job)).status).toBe(201)
    await studio.request('/api/v1/generation/jobs/job-again', { cookie: owner })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toHaveLength(1)
    await finish('job-again', 'gameOfElements/image/job-again')
    await studio.request('/api/v1/generation/jobs/job-again', { cookie: owner })
    await vi.waitFor(() => expect(received).toHaveLength(2))
  })
})

describe('runs', () => {
  it('refuses a run without its run field', async () => {
    const response = await studio.request('/api/v1/generation/runs', {
      method: 'POST',
      cookie: owner,
      body: new FormData(),
    })
    expect(response.status).toBe(400)
  })

  const startRun = (run: Record<string, unknown>) => {
    const body = new FormData()
    body.set('run', JSON.stringify({ role: 'generate', project: 'gameOfElements', ...run }))
    return studio.request('/api/v1/generation/runs', { method: 'POST', cookie: owner, body })
  }

  it("carries a local run's parameters, checked against its model, as its task's options", async () => {
    const response = await startRun({
      runId: 'run-steps',
      modelId: 'z-image-turbo',
      prompt: 'a golem of stone',
      parameters: { steps: 12, sampling_method: 'euler_a' },
    })
    expect(response.status).toBe(201)
    const job = await studio.env.STUDIO_DB.prepare(`SELECT task FROM graphicsJobs WHERE id = ?`)
      .bind('run-steps')
      .first<{ task: string }>()
    expect(JSON.parse(job?.task ?? '{}')).toMatchObject({
      options: { steps: 12, sampling_method: 'euler_a' },
    })
  })

  it('refuses parameters that are not values by key, or that the model does not take', async () => {
    const malformed = await startRun({ modelId: 'z-image-turbo', prompt: 'x', parameters: 'x' })
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toEqual({ error: 'parameters are values by key' })
    const unknown = await startRun({
      modelId: 'z-image-turbo',
      prompt: 'x',
      parameters: { strength: 0.5 },
    })
    expect(unknown.status).toBe(409)
    expect(await unknown.json()).toMatchObject({
      error: stringContaining('strength is no parameter of this model'),
    })
  })

  it('reads a run by its route and refuses an unknown route', async () => {
    const refused = await studio.request('/api/v1/generation/runs/x?route=moon', { cookie: owner })
    expect(refused.status).toBe(400)
    const unknown = await studio.request('/api/v1/generation/runs/x?route=local', { cookie: owner })
    expect(await unknown.json()).toMatchObject({ run: { status: 'failed' } })
  })
})
