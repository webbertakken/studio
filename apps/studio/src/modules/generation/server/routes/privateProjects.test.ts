// Rules: public-api.md (Private projects), brainstorming.md: a private project's jobs and files are their maker's;
// everybody else sees that a machine is busy, and no more. generation-queue.md (Run inputs): the address a worker
// fetches a run's input from is told to no one.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GlobalJobView, JobCount, WorkerView } from '../../../../shared/types/worker'
import { connectedApp } from '../../../../test/worker/connectedApp'
import { registeredWorker } from '../../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
} from '../../../../test/worker/studioWorker'

const API = '/api/v1/generation'
const MODEL = 'z-image-turbo-q4_k_m.gguf'
const WORDS = 'a secret lighthouse'
const MIGRATION = '../../../../../migrations/0024_job_makers.sql'

type Auth = { readonly cookie?: string; readonly headers?: { readonly authorization: string } }

let worker: StudioWorker
let owner: Auth
let maker: Auth
let makerId: string
let app: Auth

const run = (sql: string, ...values: unknown[]) =>
  worker.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const post = (path: string, auth: Auth, body: unknown = {}) =>
  worker.request(`${API}${path}`, { method: 'POST', ...auth, body: JSON.stringify(body) })

const read = (path: string, auth: Auth) => worker.request(`${API}${path}`, { ...auth })

const create = (auth: Auth, fields: Record<string, unknown> = {}) =>
  post('/jobs/create', auth, {
    projectId: 'brainstorm',
    model: MODEL,
    task: { kind: 'image', prompt: WORDS },
    ...fields,
  })

const made = async (auth: Auth, fields: Record<string, unknown> = {}): Promise<string> => {
  const response = await create(auth, fields)
  expect(response.status).toBe(201)
  return (await response.json<{ id: string }>()).id
}

const listed = async (auth: Auth, query = ''): Promise<GlobalJobView[]> =>
  (await (await read(`/jobs/all${query}`, auth)).json<{ jobs: GlobalJobView[] }>()).jobs

const statusOf = async (id: string) =>
  (
    await worker.env.STUDIO_DB.prepare('SELECT status, prompt FROM graphicsJobs WHERE id = ?')
      .bind(id)
      .first<{ status: string; prompt: string }>()
  )?.status

const setStatus = (id: string, status: string) =>
  run('UPDATE graphicsJobs SET status = ? WHERE id = ?', status, id)

/** The socket hub, with no machine connected. */
const hub = {
  idFromName: () => 'global',
  get: () => ({ fetch: async () => Response.json({ workers: [] }) }),
} as unknown as DurableObjectNamespace

beforeAll(async () => {
  worker = await startStudioWorker({ WORKER_CONNECTIONS: hub })
  owner = { cookie: await worker.signIn(OWNER_EMAIL) }
  await worker.request('/api/v1/invites', {
    method: 'POST',
    ...owner,
    body: JSON.stringify({ email: 'maker@studio.test', role: 'member' }),
  })
  maker = { cookie: await worker.signIn('maker@studio.test') }
  makerId = (await (await worker.request('/api/v1/me', maker)).json<{ id: string }>()).id
  app = await connectedApp(worker, {
    id: 'minis',
    memberId: makerId,
    scopes: ['jobs:run', 'jobs:read'],
  })
})

afterAll(() => worker.dispose())

describe("a private project's job", () => {
  it('is read by its maker, and unknown to everybody else', async () => {
    const id = await made(maker)

    const own = await read(`/jobs/${id}`, maker)
    expect(await own.json()).toMatchObject({ id, prompt: WORDS })

    const unknown = await (await read('/jobs/no-such-job', owner)).text()
    for (const other of [owner, app]) {
      const response = await read(`/jobs/${id}`, other)
      expect(response.status).toBe(404)
      expect(await response.text()).toBe(unknown)
      for (const route of ['local', 'hosted']) {
        const run = await read(`/runs/${id}?route=${route}`, other)
        const unknownRun = await read(`/runs/no-such-job?route=${route}`, other)
        expect(run.status).toBe(unknownRun.status)
        expect(await run.text()).toBe(await unknownRun.text())
      }
    }
    expect((await read(`/runs/${id}?route=local`, maker)).status).toBe(200)
  })

  it('shows others that a machine is busy, without its words or its id', async () => {
    const id = await made(maker)
    await run(
      "UPDATE graphicsJobs SET status = 'claimed', claimedBy = 'desk', lastError = ? WHERE id = ?",
      `failed on ${WORDS}`,
      id,
    )

    expect(await listed(maker, '?worker=desk')).toMatchObject([
      { id, prompt: WORDS, isPrivate: false },
    ])
    for (const other of [owner, app]) {
      const jobs = await listed(other, '?worker=desk')
      expect(jobs).toMatchObject([
        { gameId: 'brainstorm', status: 'claimed', claimedBy: 'desk', model: MODEL },
      ])
      expect(jobs[0]).toMatchObject({ isPrivate: true, prompt: null, lastError: null })
      const told = JSON.stringify(jobs)
      expect(told).not.toContain(id)
      expect(told).not.toContain(WORDS)
    }
  })

  it('goes without its id on the machine that runs it', async () => {
    const id = await made(maker)
    const { workerId } = await registeredWorker(worker, 'desk')
    await run('UPDATE studioWorkers SET currentJobId = ? WHERE id = ?', id, workerId)
    const runningAt = async (auth: Auth) => {
      const { workers } = await (await read('/workers', auth)).json<{ workers: WorkerView[] }>()
      return workers.map((each) => each.currentJobId)
    }

    expect(await runningAt(maker)).toEqual([id])
    expect(await runningAt(owner)).toEqual(['private'])
  })

  it('leaves the lists of others once no machine works on it', async () => {
    const id = await made(maker, { model: MODEL })
    await run("UPDATE graphicsJobs SET status = 'failed', claimedBy = 'shed' WHERE id = ?", id)

    expect(await listed(maker, '?worker=shed')).toHaveLength(1)
    expect(await listed(owner, '?worker=shed')).toEqual([])
    await setStatus(id, 'done')
    expect(await listed(owner, '?worker=shed')).toEqual([])
  })

  it('is counted for others only while a machine works on it', async () => {
    const id = await made(maker)
    await run("UPDATE graphicsJobs SET status = 'claimed', claimedBy = 'barn' WHERE id = ?", id)
    const counted = async (auth: Auth) => {
      const answer = await read('/jobs/counts?worker=barn', auth)
      const { counts } = await answer.json<{ counts: JobCount[] }>()
      return counts.reduce((total, each) => total + each.jobs, 0)
    }
    expect([await counted(maker), await counted(owner), await counted(app)]).toEqual([1, 1, 1])

    await setStatus(id, 'done')
    expect([await counted(maker), await counted(owner), await counted(app)]).toEqual([1, 0, 0])
  })

  it('is replaced, run again, cancelled and resolved by its maker only', async () => {
    const id = await made(maker)

    const replaced = await create(owner, { id, task: { kind: 'image', prompt: 'replaced' } })
    expect(replaced.status).toBe(404)
    const rerun = new FormData()
    rerun.set(
      'run',
      JSON.stringify({ role: 'generate', project: 'brainstorm', runId: id, prompt: 'replaced' }),
    )
    const ran = await worker.request(`${API}/runs`, { method: 'POST', ...owner, body: rerun })
    expect(ran.status).toBe(404)
    expect(await (await post(`/jobs/${id}/cancel`, owner)).json()).toEqual({ status: 'unchanged' })
    expect(await (await read(`/jobs/${id}`, maker)).json()).toMatchObject({
      status: 'queued',
      prompt: WORDS,
    })

    await setStatus(id, 'failed')
    expect((await post(`/jobs/${id}/retry`, owner)).status).toBe(404)
    expect(
      await (await post('/jobs/resolve', owner, { ids: [id], reason: 'mine' })).json(),
    ).toEqual({ resolved: [], unchanged: [id] })
    expect(await statusOf(id)).toBe('failed')

    expect((await post(`/jobs/${id}/retry`, maker)).status).toBe(200)
    expect(await (await post(`/jobs/${id}/cancel`, maker)).json()).toEqual({ status: 'cancelled' })
    expect((await create(maker, { id })).status).toBe(201)
  })

  it('is its app’s when an app queued it', async () => {
    const id = await made(app, { projectId: '_bench' })

    expect((await read(`/jobs/${id}`, app)).status).toBe(200)
    expect((await read(`/jobs/${id}`, maker)).status).toBe(404)
    expect((await create(app, { id, projectId: '_bench' })).status).toBe(201)
  })

  it('leaves a shared project’s jobs the team’s', async () => {
    const id = await made(maker, { projectId: 'poker' })

    expect(await (await read(`/jobs/${id}`, owner)).json()).toMatchObject({ prompt: WORDS })
    expect((await create(owner, { id, projectId: 'poker' })).status).toBe(201)
    expect(await (await post(`/jobs/${id}/cancel`, owner)).json()).toEqual({ status: 'cancelled' })
  })
})

describe("a private project's model conversion", () => {
  const TASK = {
    kind: 'model_convert',
    source: 'hf:zarqankhn/quickdraw-345-tflite@f978d83cfc41fa3c76435a4c96417e055220c735',
    file: 'quickdraw_model_int8.tflite',
    labels: 'labels.txt',
    converter: 'tf2onnx',
    opset: 13,
    gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
    recipe: 'quickdraw-issue-19',
    polarities: ['inkOnDark', 'darkOnLight'],
    referenceCount: 20,
  }

  it('is read by its maker, and unknown to everybody else', async () => {
    const id = await made(maker)
    await run(
      "UPDATE graphicsJobs SET kind = 'model_convert', status = 'failed', lastError = ? WHERE id = ?",
      WORDS,
      id,
    )
    const path = `/model-conversions/${id}?project=brainstorm`

    expect(await (await read(path, maker)).text()).toContain(WORDS)
    for (const other of [owner, app]) expect((await read(path, other)).status).toBe(404)
  })

  it('is made in the owner’s projects by nobody else', async () => {
    const answer = await post('/model-conversions', maker, { projectId: 'x-audition', task: TASK })

    expect(answer.status).toBe(403)
    expect(await answer.json()).toMatchObject({ code: 'owner_only' })
  })
})

describe("a private project's run at a hosted provider", () => {
  /** Starts a hosted run; without a provider's key it is refused, and its call keeps why. */
  const called = async (auth: Auth, project = 'brainstorm') => {
    const runId = crypto.randomUUID()
    const form = new FormData()
    form.set(
      'run',
      JSON.stringify({ role: 'generate', project, runId, modelId: 'flux-3', prompt: WORDS }),
    )
    const answer = await worker.request(`${API}/runs`, { method: 'POST', ...auth, body: form })
    expect(await answer.json()).toMatchObject({ reason: 'no-key' })
    await run(
      'UPDATE studioHostedCalls SET error = ? WHERE id = ?',
      `the provider refused "${WORDS}"`,
      runId,
    )
    return runId
  }

  const answered = async (auth: Auth, id: string, route = 'hosted') => {
    const response = await read(`/runs/${id}?route=${route}`, auth)
    return { status: response.status, body: await response.text() }
  }

  it('is read by its maker, and unknown to everybody else', async () => {
    const id = await called(maker)

    expect((await answered(maker, id)).body).toContain(WORDS)
    for (const other of [owner, app])
      expect(await answered(other, id)).toEqual(await answered(other, 'no-such-run'))
  })

  it('is its app’s when an app started it', async () => {
    const id = await called(app, '_bench')

    expect((await answered(app, id)).body).toContain(WORDS)
    expect((await answered(maker, id)).body).not.toContain(WORDS)
  })

  it('leaves a shared project’s runs the team’s', async () => {
    const id = await called(maker, 'poker')

    expect((await answered(owner, id)).body).toContain(WORDS)
  })

  it('gives its id, and the file under it, to nobody else', async () => {
    const id = await called(maker)
    await worker.env.STUDIO_ASSETS.put(
      `brainstorm/image/${id}/_meta.json`,
      JSON.stringify({ currentVersion: 1, versions: [] }),
    )
    const again = new FormData()
    again.set(
      'run',
      JSON.stringify({ role: 'generate', project: 'brainstorm', runId: id, prompt: 'mine' }),
    )

    const taken = await worker.request(`${API}/runs`, { method: 'POST', ...owner, body: again })
    expect(taken.status).toBe(404)
    expect((await create(owner, { id })).status).toBe(404)
    expect((await read(`/assets/brainstorm/image/${id}/versions`, owner)).status).toBe(404)
    expect((await read(`/assets/brainstorm/image/${id}/versions`, maker)).status).toBe(200)
  })

  it('stands among a provider’s last calls without its words or its id', async () => {
    const id = await called(maker)

    for (const each of [maker, owner]) {
      const answer = await worker.request('/api/v1/hosted/hosted/providers', each)
      const told = await answer.text()
      expect(told).toContain('no-key')
      expect(told).not.toContain(WORDS)
      expect(told).not.toContain(id)
    }
  })
})

describe("a private project's files", () => {
  const folder = (id: string) => `/assets/brainstorm/image/${id}`

  const upload = (auth: Auth, name: string) => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'a.png'))
    for (const [key, value] of Object.entries({
      game: 'brainstorm',
      type: 'image',
      name,
      ext: 'png',
    }))
      form.set(key, value)
    return worker.request(`${API}/assets/upload`, { method: 'POST', ...auth, body: form })
  }

  it('are uploaded, listed and rolled back by their maker only', async () => {
    const id = await made(maker)
    expect((await upload(maker, id)).status).toBe(201)

    const back = (auth: Auth) =>
      worker.request(`${API}${folder(id)}/rollback`, {
        method: 'PUT',
        ...auth,
        body: JSON.stringify({ version: 1, ext: 'png' }),
      })
    for (const other of [owner, app]) {
      expect((await upload(other, id)).status).toBe(404)
      expect((await read(`${folder(id)}/versions`, other)).status).toBe(404)
      expect((await back(other)).status).toBe(404)
    }
    expect((await upload(owner, 'nobodys')).status).toBe(404)
    const versions = await read(`${folder(id)}/versions`, maker)
    expect(await versions.json()).toMatchObject({ versions: [{ version: 1 }] })
    expect((await back(maker)).status).toBe(200)
  })

  it('are not sent to review, where the whole team looks', async () => {
    const id = await made(maker)
    await upload(maker, id)
    const sent = await worker.request('/api/v1/review/items', {
      method: 'POST',
      ...owner,
      body: JSON.stringify({ asset: `brainstorm/image/${id}`, title: 'Look' }),
    })
    expect(sent.status).toBe(404)
  })
})

describe("a run input's address", () => {
  it('is left out of the task a job is read with, and everything else stays', async () => {
    const id = await made(maker, {
      projectId: '__prototype__',
      task: {
        kind: 'image',
        prompt: WORDS,
        refImageUrl: `${TEST_ORIGIN}/api/v1/playground/run-input/r1/picture`,
        maskUrl: 'https://studio.minis.gg/playground/api/run-input/r1/mask',
        initImageUrl: 'https://studio-app.minis.gg/differences/api/bench-input/r1/case-1',
      },
    })
    for (const caller of [maker, owner]) {
      const { task } = await (await read(`/jobs/${id}`, caller)).json<{ task: string }>()
      expect(task).not.toContain('run-input')
      expect(JSON.parse(task)).toMatchObject({
        prompt: WORDS,
        initImageUrl: 'https://studio-app.minis.gg/differences/api/bench-input/r1/case-1',
      })
    }
  })
})

describe('the makers of the hosted calls already made', () => {
  it('are the benchmark’s app, and nobody for the rest', async () => {
    const migration = await readFile(
      resolve(import.meta.dirname, '../../../../../migrations/0031_hosted_call_makers.sql'),
      'utf8',
    )
    const call = (id: string, project: string) =>
      run(
        `INSERT INTO studioHostedCalls (id, provider, modelId, endpoint, mode, gameId, requestedBy, assetName, status,
           error, estimateMicroUsd, month, createdAt)
         VALUES (?, 'bfl', 'flux-3', 'flux-3-image', 'generate', ?, 'someone', '', 'failed', ?, 0, '2026-12', '')`,
        id,
        project,
        WORDS,
      )
    await call('old-bench', '_bench')
    await call('old-brainstorm', 'brainstorm')

    for (const statement of migration.split('--> statement-breakpoint'))
      if (statement.includes('UPDATE')) await run(statement)

    expect(await (await read('/runs/old-bench?route=hosted', app)).text()).toContain(WORDS)
    for (const each of [maker, owner, app])
      expect(await (await read('/runs/old-brainstorm?route=hosted', each)).text()).not.toContain(
        WORDS,
      )
  })
})

describe('the makers of the jobs already queued', () => {
  it('are the members whose pictures they draw, and the benchmark’s app', async () => {
    const migration = await readFile(resolve(import.meta.dirname, MIGRATION), 'utf8')
    const statements = migration
      .split('--> statement-breakpoint')
      .filter((statement) => statement.includes('UPDATE'))
    const id = await made(maker)
    const orphan = await made(maker)
    const bench = await made(app, { projectId: '_bench' })
    await run('UPDATE graphicsJobs SET maker = NULL')
    await run(
      `INSERT INTO brainstormPictures (id, brainstormId, uid, queryId, slot, position, direction, prompt, fullPrompt,
         modelId, seed, createdAt)
       VALUES (?, 'b', ?, 'q', 'idea', 0, '', ?, ?, ?, 1, '')`,
      id,
      makerId,
      WORDS,
      WORDS,
      MODEL,
    )

    for (const statement of statements) await run(statement)

    expect((await read(`/jobs/${id}`, maker)).status).toBe(200)
    expect((await read(`/jobs/${bench}`, app)).status).toBe(200)
    // A job nobody is known to have made is nobody's to read.
    expect((await read(`/jobs/${orphan}`, maker)).status).toBe(404)
  })
})
