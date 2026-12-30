// Rules: audio-judges.md (The job, The judges), generation-queue.md (Run inputs): any files are heard by the judge the
// studio's owner chose, and a take is opened by the key in its address alone, while its job is in flight.
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { Wav } from '../../../../shared/audition/ear/wav'
import type { HearingView } from '../../../../shared/listening/hearingApi'
import type { AudioJudgeTask } from '../../../../shared/types/audioJudge'
import { HARBOUR_HEARING, heardTake } from '../../../../shared/types/hearing.fixture'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
} from '../../../../test/worker/studioWorker'
import { TakeAddress } from '../hearings/takeAddress'
import { RunInputs } from '../roles/runInputs'
import { writeJsonLiveCheck } from '../verification/liveCheck'

const API = '/api/v1/generation'
const JUDGE = 'harbour-judge'
const KEY = 'a'.repeat(32)

let worker: StudioWorker
let owner: string
let member: string

const wav = (samples: number) =>
  Wav.write({ rate: 16_000, samples: new Float32Array(samples).fill(0.25) })
const nameOf = (bytes: Uint8Array) => `${createHash('sha256').update(bytes).digest('hex')}.wav`

const upload = (cookie: string, bytes: Uint8Array<ArrayBuffer>, name = nameOf(bytes)) =>
  worker.request(`${API}/hearings/files/${name}`, { method: 'PUT', cookie, body: bytes })

const send = (method: string, path: string, cookie: string, body: unknown) =>
  worker.request(`${API}${path}`, { method, cookie, body: JSON.stringify(body) })

const ask = (cookie: string, file: string) =>
  send('POST', '/hearings', cookie, { ...HARBOUR_HEARING, takes: [{ id: 'a1', file }] })

const taskOf = async (id: string): Promise<AudioJudgeTask> => {
  const row = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ task: string }>()
  return JSON.parse(row?.task ?? '{}') as AudioJudgeTask
}

const setJob = (id: string, status: string, result: unknown = null) =>
  worker.env.STUDIO_DB.prepare('UPDATE graphicsJobs SET status = ?, resultJson = ? WHERE id = ?')
    .bind(status, result === null ? null : JSON.stringify(result), id)
    .run()

const hub = {
  idFromName: () => 'global',
  get: () => ({ fetch: async () => Response.json({ workers: [] }) }),
} as unknown as DurableObjectNamespace

beforeAll(async () => {
  worker = await startStudioWorker({ WORKER_CONNECTIONS: hub })
  owner = await worker.signIn(OWNER_EMAIL)
  await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = await worker.signIn('member@studio.test')
})

afterAll(async () => {
  await worker.dispose()
})

describe('the judges of the studio', () => {
  it('are none at first, and a hearing says so', async () => {
    const bytes = wav(100)
    await upload(member, bytes)

    const asked = await ask(member, nameOf(bytes))

    expect(asked.status).toBe(409)
    expect(await asked.json()).toMatchObject({ code: 'no_judge' })
  })

  it('are models of the registry whose pipeline is a judge', async () => {
    const add = (id: string, pipeline: string) =>
      send('POST', '/models', owner, {
        id,
        displayName: id,
        kind: 'audio_judge',
        engine: 'torch',
        vramGbEstimate: 12,
        files: [],
        cliDefaults: { pipeline, maxVramGib: 11 },
        supportedFields: ['brief', 'questions', 'takes'],
        exposedFields: [],
      })
    const checkOf = async (response: Response) =>
      (await response.json<{ staticCheck: { ok: boolean; error?: string } }>()).staticCheck

    expect(await checkOf(await add(JUDGE, 'harbour_judge'))).toMatchObject({ ok: true })
    expect((await checkOf(await add('no-judge', 'trellis2'))).error).toContain('must be a judge')
  })

  it('are proven by one hearing, which leaves no file', async () => {
    const jobId = 'verify-harbour-judge-1'
    await send('POST', `/models/${JUDGE}/verify-run`, owner, {})
    await worker.env.STUDIO_DB.prepare(
      "UPDATE graphicsJobs SET id = ? WHERE gameId = '_verification' AND model = ?",
    )
      .bind(jobId, JUDGE)
      .run()

    await writeJsonLiveCheck(createGraphicsDatabase(worker.env.STUDIO_DB), jobId)

    const model = await worker.request(`${API}/models/${JUDGE}`, { cookie: member })
    expect(await model.json()).toMatchObject({ liveCheck: { ok: true } })
    expect((await taskOf(jobId)).questions).toHaveLength(2)
  })

  it('are chosen by the owner, among the judges alone', async () => {
    const choose = (cookie: string, modelId: string) =>
      send('PUT', '/model-roles/defaults/judge_sound', cookie, { modelId, reason: 'it hears' })

    expect((await choose(member, JUDGE)).status).toBe(403)
    expect((await choose(owner, 'sdxl-inpaint')).status).toBe(404)
    expect((await choose(owner, JUDGE)).status).toBe(200)
    const roles = await worker.request(`${API}/model-roles`, { cookie: member })
    expect(await roles.json()).toMatchObject({
      judges: { judge_sound: { modelId: JUDGE }, judge_music: null },
    })
  })
})

describe('a hearing of any files', () => {
  it('refuses a file under another name, and one that is no sound', async () => {
    const other = await upload(member, wav(10), nameOf(wav(11)))
    const words = new TextEncoder().encode('no sound at all')
    const noSound = await upload(member, words)

    expect([other.status, noSound.status]).toEqual([400, 400])
  })

  it('refuses a take that another member brought in', async () => {
    const bytes = wav(120)
    await upload(member, bytes)

    expect((await ask(owner, nameOf(bytes))).status).toBe(400)
  })

  it('waits in the queue, its take open to its worker alone and only while it is in flight', async () => {
    const bytes = wav(200)
    await upload(member, bytes)
    const asked = await ask(member, nameOf(bytes))
    const { id } = await asked.json<{ id: string }>()
    const { takes, ...task } = await taskOf(id)
    const address = new URL(takes[0]?.url ?? '')
    const open = (path: string) => worker.request(path)

    expect(asked.status).toBe(201)
    expect(task).toEqual({ kind: 'audio_judge', ...HARBOUR_HEARING })
    expect(address.origin).toBe(TEST_ORIGIN)
    const brought = await open(address.pathname)
    expect(new Uint8Array(await brought.arrayBuffer())).toEqual(bytes)
    expect((await open(address.pathname.replace(/[0-9a-f]{32}/, '0'.repeat(32)))).status).toBe(404)
    expect((await open(address.pathname.replace(/[0-9a-f]{64}/, '0'.repeat(64)))).status).toBe(404)
    await setJob(id, 'done')
    expect((await open(address.pathname)).status).toBe(404)
  })

  it('tells nobody the address of a take', async () => {
    const bytes = wav(210)
    await upload(member, bytes)
    const { id } = await (await ask(member, nameOf(bytes))).json<{ id: string }>()

    const job = await (await worker.request(`${API}/jobs/${id}`, { cookie: member })).text()

    expect(job).toContain('a crate is set down')
    expect(job).not.toContain('run-input')
  })

  it('is read with what the judge said of every take', async () => {
    const bytes = wav(220)
    await upload(member, bytes)
    const { id } = await (await ask(member, nameOf(bytes))).json<{ id: string }>()
    const read = async () =>
      (await worker.request(`${API}/hearings/${id}`, { cookie: member })).json<HearingView>()

    expect(await read()).toMatchObject({ status: 'queued', model: JUDGE, result: null })
    const said = { ...heardTake('a1', { 'dry-knock': 0.9, voice: 0.1 }), likeness: 0.4 }
    await setJob(id, 'done', { judge: 'harbour_judge', silence: {}, takes: [said], seconds: 2 })
    expect(await read()).toMatchObject({
      status: 'done',
      error: null,
      result: { takes: [said] },
      order: [{ id: 'a1', rank: 1, isGoodEnough: true }],
    })
    await setJob(id, 'done', { judge: 'harbour_judge' })
    expect(await read()).toMatchObject({ status: 'failed', result: null })
  })

  it('is retried with its takes at the studio’s address of today', () => {
    const url = (origin: string) =>
      TakeAddress.place(origin, 'job', 'adhoc/run-inputs/heard-a.wav').replace(/[0-9a-f]{32}/, KEY)
    const task = (origin: string) =>
      JSON.stringify({ kind: 'audio_judge', takes: [{ id: 'a1', url: url(origin) }] })

    expect(RunInputs.at(task('https://before.test'), TEST_ORIGIN)).toBe(task(TEST_ORIGIN))
  })

  it('has no other way in: a job made by hand names no addresses', async () => {
    const made = await send('POST', '/jobs/create', member, {
      model: JUDGE,
      task: {
        kind: 'audio_judge',
        ...HARBOUR_HEARING,
        takes: [{ id: 'a1', url: `${TEST_ORIGIN}/api/v1/generation/run-input/a/b/c.wav` }],
      },
    })

    expect(made.status).toBe(400)
  })
})
