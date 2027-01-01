// Rules: picture-benchmark.md: a member reads how the models stand, and nobody but the owner and their agents the cases.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AgentTokenStore } from '../../../../server/auth/agentTokens'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import { PlayerUid, sha256Hex } from '../../../../shared/kernel'
import { type BenchPush, comparison } from '../../../../shared/pictureBenchmark/pictureBenchmark'
import {
  harbourCase,
  type HarbourFiles,
  harbourPictures,
  harbourResult,
} from '../../../../shared/pictureBenchmark/pictureBenchmark.fixture'
import { connectedApp } from '../../../../test/worker/connectedApp'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import {
  OWNER_EMAIL,
  startStudioWorker,
  type StudioWorker,
} from '../../../../test/worker/studioWorker'
import { PictureBenchmarkStore } from '../pictureBenchmark/pictureBenchmarkStore'

const API = '/api/v1/generation/picture-benchmark'
const webp = (words: string) => new TextEncoder().encode(`RIFF0000WEBP${words}`)
const PICTURES = [
  'the quay',
  'the quay without a gull',
  'the same, laid in',
  'its colours matched',
].map(webp)

let worker: StudioWorker
let owner: string
let member: string
let names: readonly string[]
let files: HarbourFiles

const put = (path: string, cookie: string, body: BodyInit) =>
  worker.request(`${API}${path}`, { method: 'PUT', cookie, body })
const bring = (push: Partial<BenchPush>, cookie = owner) => put('', cookie, JSON.stringify(push))
const bringPictures = async () => {
  for (const [at, bytes] of PICTURES.entries()) await put(`/pictures/${names[at]}`, owner, bytes)
}
const bringAll = async () => {
  await bringPictures()
  return bring(harbourPictures(files))
}
const read = async (query: string, cookie = owner) =>
  comparison.parse(await (await worker.request(`${API}?${query}`, { cookie })).json())
/** The token of an agent that acts for the owner. */
const ownersAgent = async (): Promise<string> => {
  const row = await worker.env.STUDIO_DB.prepare('SELECT id FROM user WHERE email = ?')
    .bind(OWNER_EMAIL)
    .first<{ id: string }>()
  const uid = PlayerUid.parse(row?.id)
  if (!uid.ok) throw new Error('no owner')
  const { grant } = await new AgentTokenStore(createStudioDatabase(worker.env.STUDIO_DB)).mint({
    uid: uid.value,
    label: 'agent-cli',
  })
  return grant.accessToken
}

const RUN_AT = '2026-12-01T10:00:00.000Z'
const SMEAR = { runAt: RUN_AT, verdict: 'fail', note: 'a smear' } as const
const say = (modelId: string, said: unknown = SMEAR, cookie = owner) =>
  put(`/results/v1-r01/${modelId}/said`, cookie, JSON.stringify(said))

beforeAll(async () => {
  worker = await startStudioWorker()
  owner = await worker.signIn(OWNER_EMAIL)
  await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = await worker.signIn('member@studio.test')
  names = await Promise.all(PICTURES.map(async (bytes) => `${await sha256Hex(bytes)}.webp`))
  const [original = '', raw = '', composite = '', matched = ''] = names
  files = { original, raw, composite, matched }
})
afterAll(() => worker.dispose())
beforeEach(async () => {
  const { STUDIO_DB, STUDIO_ASSETS } = worker.env
  await STUDIO_DB.batch(
    ['Decision', 'Result', 'Model', 'Case'].map((table) =>
      STUDIO_DB.prepare(`DELETE FROM pictureBench${table}`),
    ),
  )
  await STUDIO_DB.prepare('DELETE FROM studioModelRoleDefaults').run()
  const { objects } = await STUDIO_ASSETS.list({ prefix: '_picture-benchmark/' })
  if (objects.length > 0) await STUDIO_ASSETS.delete(objects.map(({ key }) => key))
})

describe('a benchmark of picture models', () => {
  it('is empty before anything was brought in', async () => {
    expect(await read('mode=removal')).toEqual({
      mode: 'removal',
      caseCount: 0,
      models: [],
      chosen: null,
      recommended: null,
      pair: { reference: null, other: null },
      cases: [],
    })
  })

  it('compares the model at work with the recommended one, case by case', async () => {
    expect((await bringAll()).status).toBe(200)
    await worker.env.STUDIO_DB.prepare(
      "INSERT INTO studioModelRoleDefaults (role, modelId, updatedAt, updatedBy) VALUES ('remove', 'gannet', '2026-12-13T10:00:00.000Z', 'Keeper')",
    ).run()

    const shown = await read('mode=removal')

    expect(shown).toMatchObject({
      caseCount: 8,
      chosen: { modelId: 'gannet', since: '2026-12-13T10:00:00.000Z' },
      recommended: { modelId: 'petrel' },
      pair: { reference: 'gannet', other: 'petrel' },
    })
    expect(shown.models.map(({ id, standing }) => [id, standing.passed, standing.run])).toEqual([
      ['cormorant-of-the-outer-skerries', 0, 8],
      ['gannet', 4, 8],
      ['petrel', 4, 8],
      ['puffin', 0, 0],
    ])
    expect(shown.cases?.map(({ id }) => id)).toEqual(
      Array.from({ length: 8 }, (_, at) => `v1-r0${at + 1}`),
    )
    expect(Object.keys(shown.cases?.[0]?.results ?? {}).toSorted()).toEqual(['gannet', 'petrel'])
    expect(shown.cases?.[0]?.results['petrel']?.owner).toEqual({ verdict: null, note: null })
  })

  it('compares the two that are asked for', async () => {
    await bringAll()

    const { pair, cases } = await read(
      'mode=edit&reference=petrel&other=cormorant-of-the-outer-skerries',
    )

    expect(pair).toEqual({ reference: 'petrel', other: 'cormorant-of-the-outer-skerries' })
    expect(Object.keys(cases?.[0]?.results ?? {})).toHaveLength(2)
  })

  it('refuses work it does not know', async () => {
    expect((await worker.request(`${API}?mode=paint`, { cookie: owner })).status).toBe(400)
  })

  it('shows the newest version alone', async () => {
    await bringAll()
    await bring({ cases: [harbourCase('removal', files, 0, { id: 'v10-r01', version: 'v10' })] })
    await bring({ cases: [harbourCase('removal', files, 0, { id: 'v9-r01', version: 'v9' })] })

    const { cases, models } = await read('mode=removal')

    expect(cases?.map(({ id }) => id)).toEqual(['v10-r01'])
    expect(models.every(({ standing }) => standing.run === 0)).toBe(true)
  })

  it('reads few rows, however much was measured', async () => {
    await bringAll()
    const { db, cost } = countedDatabase(worker.env.STUDIO_DB)

    await PictureBenchmarkStore.compare(db, {
      mode: 'removal',
      reference: null,
      other: null,
      opensCases: true,
      chosen: null,
    })

    expect(cost.rows).toBeLessThan(120)
  })
})

describe('who reads it', () => {
  it('shows a member how the models stand, and nothing of a case', async () => {
    await bringAll()

    const answer = await (await worker.request(`${API}?mode=generate`, { cookie: member })).text()

    expect(comparison.parse(JSON.parse(answer))).toMatchObject({
      cases: null,
      recommended: { modelId: 'petrel', reasoning: null },
      models: [{}, { standing: { run: 8 } }, {}, {}],
    })
    for (const secret of ['A busy harbour', 'The quay', '.webp', 'smear'])
      expect(answer).not.toContain(secret)
  })

  it('opens a picture to the owner, and to nobody else', async () => {
    await bringPictures()

    const picture = await worker.request(`${API}/pictures/${files.raw}`, { cookie: owner })

    expect(picture.status).toBe(200)
    expect(picture.headers.get('content-type')).toBe('image/webp')
    expect(picture.headers.get('cache-control')).toContain('private')
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PICTURES[1])
    expect((await worker.request(`${API}/pictures/${files.raw}`, { cookie: member })).status).toBe(
      403,
    )
    expect((await worker.request(`${API}/pictures/${files.raw}`)).status).toBe(401)
    const key = `_picture-benchmark/${files.raw}`
    expect((await worker.request(`/api/v1/generation/assets/${key}`)).status).toBe(404)
  })

  it('tells a connected app the models, and neither how they stand nor a case', async () => {
    await bringAll()
    const row = await worker.env.STUDIO_DB.prepare('SELECT id FROM user WHERE email = ?')
      .bind(OWNER_EMAIL)
      .first<{ id: string }>()
    const app = await connectedApp(worker, {
      id: 'workbench',
      memberId: row?.id ?? '',
      scopes: ['jobs:read'],
    })

    const answer = await (await worker.request(`${API}/models`, app)).text()

    expect(JSON.parse(answer)).toMatchObject({
      models: [
        { id: 'cormorant-of-the-outer-skerries', usage: 'research-only' },
        { id: 'gannet', label: 'Gannet', modes: ['removal', 'edit', 'generate'] },
        { id: 'petrel' },
        { id: 'puffin' },
      ],
    })
    expect(answer).not.toContain('standing')
    expect((await worker.request(`${API}?mode=removal`, app)).status).toBe(403)
    expect((await worker.request(`${API}/pictures/${files.raw}`, app)).status).toBe(403)
  })

  it('takes nothing from a member', async () => {
    expect((await bring(harbourPictures(files), member)).status).toBe(403)
    expect((await put(`/pictures/${files.raw}`, member, PICTURES[1] ?? '')).status).toBe(403)
  })

  it('takes it from an agent of the owner', async () => {
    const push = await worker.request(API, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${await ownersAgent()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ models: harbourPictures(files).models }),
    })
    expect(push.status).toBe(200)
  })
})

describe('a job of the benchmark', () => {
  /** Queued as the runner does it, for a machine to change the original. */
  const queue = async (id: string, told: { project?: string; path?: string } = {}) => {
    const { project = '_bench', path = `${API}/inputs/${id}/${files.original}` } = told
    const queued = await worker.request('/api/v1/generation/jobs/create', {
      method: 'POST',
      cookie: owner,
      body: JSON.stringify({
        id,
        projectId: project,
        model: 'z-image-turbo-q4_k_m.gguf',
        task: { kind: 'image', prompt: 'no gull', refImageUrl: `https://studio.test${path}` },
      }),
    })
    expect(queued.status).toBe(201)
  }
  const fetched = (id: string, file = files.original) =>
    worker.request(`${API}/inputs/${id}/${file}`)

  it('hands its original to the machine that has it, without a sign-in, until it is done', async () => {
    await bringPictures()
    await queue('bench-quay-1')

    const picture = await fetched('bench-quay-1')
    expect(picture.status).toBe(200)
    expect(picture.headers.get('cache-control')).toBe('private, no-store')
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PICTURES[0])

    await worker.env.STUDIO_DB.prepare(
      "UPDATE graphicsJobs SET status = 'done' WHERE id = 'bench-quay-1'",
    ).run()
    expect((await fetched('bench-quay-1')).status).toBe(404)
  })

  it('hands out nothing else: no other picture, and none for another job', async () => {
    await bringPictures()
    await queue('bench-quay-2')
    await queue('quay-of-another-project', { project: 'adhoc' })
    await queue('bench-without-picture', { path: '/elsewhere.webp' })

    expect((await fetched('bench-quay-2', files.raw)).status).toBe(404)
    expect((await fetched('quay-of-another-project')).status).toBe(404)
    expect((await fetched('bench-without-picture')).status).toBe(404)
    expect((await fetched('bench-nobody-queued')).status).toBe(404)
  })
})

describe('the owner’s word', () => {
  const petrel = async () =>
    (await read('mode=removal&reference=petrel')).cases?.[0]?.results['petrel']?.owner

  it('counts before the agent’s, and is taken back', async () => {
    await bringAll()
    const passed = async () =>
      (await read('mode=removal')).models.find(({ id }) => id === 'petrel')?.standing
    expect(await passed()).toMatchObject({ passed: 4, disagreements: 0 })

    expect((await say('petrel', { ...SMEAR, verdict: 'pass' })).status).toBe(200)
    expect(await passed()).toMatchObject({ passed: 5, disagreements: 1 })
    expect(await petrel()).toEqual({ verdict: 'pass', note: 'a smear' })

    await say('petrel', { runAt: RUN_AT, verdict: null, note: null })
    expect(await petrel()).toEqual({ verdict: null, note: null })
  })

  it('is of the run that was looked at', async () => {
    await bringAll()

    const late = await say('petrel', { ...SMEAR, runAt: '2026-11-01T10:00:00.000Z' })

    expect(late.status).toBe(409)
    expect(await petrel()).toEqual({ verdict: null, note: null })
    expect((await say('auk')).status).toBe(409)
  })

  it('is nobody else’s: no member’s, and not that of an agent of the owner', async () => {
    await bringAll()
    const byAgent = await worker.request(`${API}/results/v1-r01/petrel/said`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${await ownersAgent()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(SMEAR),
    })

    expect(byAgent.status).toBe(403)
    expect((await say('petrel', SMEAR, member)).status).toBe(403)
    expect(await petrel()).toEqual({ verdict: null, note: null })
  })

  it.each([
    ['another verdict', { ...SMEAR, verdict: 'perhaps' }],
    ['a note without words', { ...SMEAR, note: '  ' }],
    ['no run', { verdict: 'pass', note: null }],
  ])('is refused with %s', async (_, said) => {
    await bringAll()

    expect((await say('petrel', said)).status).toBe(400)
  })
})

describe('a push', () => {
  it('asks for pictures before rows, and for the missing ones alone', async () => {
    await put(`/pictures/${files.original}`, owner, PICTURES[0] ?? '')

    const missing = await worker.request(`${API}/pictures/missing`, {
      method: 'POST',
      cookie: owner,
      body: JSON.stringify({ files: names }),
    })

    expect(await missing.json()).toEqual({ missing: names.slice(1) })
    expect((await bring(harbourPictures(files))).status).toBe(409)
    expect((await read('mode=removal')).caseCount).toBe(0)
  })

  it('keeps no picture under the name of another, and nothing that is none', async () => {
    const other = await put(`/pictures/${files.raw}`, owner, PICTURES[0] ?? '')
    const words = new TextEncoder().encode('no picture at all')
    const none = await put(`/pictures/${await sha256Hex(words)}.webp`, owner, words)

    expect([other.status, none.status]).toEqual([400, 400])
  })

  it('refuses what leans on nothing, and writes none of it', async () => {
    await bringPictures()
    const { models, results } = harbourPictures(files)

    const answer = await bring({ models, results })

    expect(answer.status).toBe(400)
    expect(await answer.text()).toContain('no such case')
    expect((await read('mode=removal')).models).toEqual([])
  })

  it('keeps what the owner said of a run, and lets it go with a new one', async () => {
    await bringAll()
    await say('petrel')
    await say('gannet')
    const quay = harbourCase('removal', files)

    await bring({
      results: [
        harbourResult(quay, 'petrel', files, {
          agent: { verdict: 'pass', reason: 'Looked again' },
        }),
        harbourResult(quay, 'gannet', files, { runAt: '2026-12-09T10:00:00.000Z' }),
      ],
    })

    const [first] = (await read('mode=removal&reference=petrel&other=gannet')).cases ?? []
    expect(first?.results['petrel']).toMatchObject({
      agent: { reason: 'Looked again' },
      owner: { verdict: 'fail', note: 'a smear' },
    })
    expect(first?.results['gannet']?.owner).toEqual({ verdict: null, note: null })
  })

  it('never puts an older run in the place of a newer one', async () => {
    await bringAll()
    const quay = harbourCase('removal', files)

    await bring({
      results: [
        harbourResult(quay, 'petrel', files, { runAt: '2026-11-01T10:00:00.000Z', seconds: 99 }),
      ],
    })

    const [first] = (await read('mode=removal&reference=petrel')).cases ?? []
    expect(first?.results['petrel']?.seconds).toBe(6.4)
  })
})
