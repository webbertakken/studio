// Rules: audio-judges.md, "Benchmark": a member reads the numbers, and nobody but the owner and their agents the cases.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AgentTokenStore } from '../../../../server/auth/agentTokens'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import { PlayerUid, sha256Hex } from '../../../../shared/kernel'
import { benchCases, benchmarkView } from '../../../../shared/listening/judgeBenchmark'
import { harbourBenchmark } from '../../../../shared/listening/judgeBenchmark.fixture'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import {
  OWNER_EMAIL,
  startStudioWorker,
  type StudioWorker,
} from '../../../../test/worker/studioWorker'

const API = '/api/v1/generation/judge-benchmark'
const flac = (words: string) => new TextEncoder().encode(`fLaC${words}`)
const TAKES = [flac('a knock'), flac('a rope')]

let worker: StudioWorker
let owner: string
let member: string
let files: readonly string[]

const send = (
  path: string,
  cookie: string,
  {
    body,
    ...init
  }: { readonly method?: string; readonly body?: BodyInit; headers?: HeadersInit } = {},
) => worker.request(`${API}${path}`, { cookie, ...init, ...(body === undefined ? {} : { body }) })
const put = (path: string, cookie: string, body: BodyInit) =>
  send(path, cookie, { method: 'PUT', body })

const push = async (benchmark = harbourBenchmark({ files })) => {
  for (const [index, bytes] of TAKES.entries()) await put(`/takes/${files[index]}`, owner, bytes)
  return put('', owner, JSON.stringify(benchmark))
}
const keys = async () =>
  (await worker.env.STUDIO_ASSETS.list({ prefix: '_judge-benchmark/' })).objects.map(
    ({ key }) => key,
  )

beforeAll(async () => {
  worker = await startStudioWorker()
  owner = await worker.signIn(OWNER_EMAIL)
  await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = await worker.signIn('member@studio.test')
  files = await Promise.all(TAKES.map(async (bytes) => `${await sha256Hex(bytes)}.flac`))
})
afterAll(() => worker.dispose())
beforeEach(async () => {
  const old = await keys()
  if (old.length > 0) await worker.env.STUDIO_ASSETS.delete(old)
})

describe('a benchmark that is brought in', () => {
  it('is none before that', async () => {
    const view = benchmarkView.parse(await (await send('', member)).json())

    expect(view).toEqual({ numbers: null, opensCases: false })
    expect((await send('/cases/sound-webber', owner)).status).toBe(404)
  })

  it('shows a member its numbers, and not one of its cases', async () => {
    expect((await push()).status).toBe(200)

    const answer = await (await send('', member)).text()

    expect(benchmarkView.parse(JSON.parse(answer))).toMatchObject({
      opensCases: false,
      numbers: { judges: [{ model: 'harbour-ear' }, {}, {}, {}, {}] },
    })
    expect(answer).not.toContain('What a player should hear')
    expect(answer).not.toContain('.flac')
  })

  it('opens a test and its takes to the owner', async () => {
    await push()

    const { cases } = benchCases.parse(await (await send('/cases/sound-webber', owner)).json())
    const take = await send(`/takes/${files[0]}`, owner, { headers: { range: 'bytes=0-3' } })

    expect(cases).toHaveLength(30)
    expect(take.status).toBe(206)
    expect(take.headers.get('content-type')).toBe('audio/flac')
    expect(take.headers.get('cache-control')).toContain('private')
    expect(await take.text()).toBe('fLaC')
  })

  it('opens them to an agent of the owner as well', async () => {
    await push()
    const row = await worker.env.STUDIO_DB.prepare('SELECT id FROM user WHERE email = ?')
      .bind(OWNER_EMAIL)
      .first<{ id: string }>()
    const uid = PlayerUid.parse(row?.id)
    if (!uid.ok) throw new Error('no owner')
    const { grant } = await new AgentTokenStore(createStudioDatabase(worker.env.STUDIO_DB)).mint({
      uid: uid.value,
      label: 'agent-cli',
    })

    const answer = await worker.request(`${API}/cases/sound-webber`, {
      headers: { authorization: `Bearer ${grant.accessToken}` },
    })

    expect(answer.status).toBe(200)
  })

  it('takes the place of the one before, whose cases go', async () => {
    await push()
    const before = (await keys()).filter((key) => key.includes('/cases/'))
    await push(harbourBenchmark({ files, judges: 6 }))
    const after = (await keys()).filter((key) => key.includes('/cases/'))

    expect(after).toHaveLength(before.length)
    expect(after.some((key) => before.includes(key))).toBe(false)
    expect((await push(harbourBenchmark({ files, judges: 6 }))).status).toBe(200)
    expect((await send('/cases/sound-webber', owner)).status).toBe(200)
  })
})

describe('what is refused', () => {
  it.each([
    ['/cases/sound-webber', 'GET'],
    [`/takes/${'a'.repeat(64)}.flac`, 'GET'],
    [`/takes/${'a'.repeat(64)}.flac`, 'PUT'],
    ['/takes/missing', 'POST'],
    ['', 'PUT'],
  ])('is %s by %s to a member', async (path, method) => {
    const body = method === 'GET' ? {} : { body: '{}' }

    expect((await send(path, member, { method, ...body })).status).toBe(403)
  })

  it('is a benchmark whose takes are not all here, which names how many', async () => {
    await put(`/takes/${files[0]}`, owner, TAKES[0] ?? '')
    const asked = await send('/takes/missing', owner, {
      method: 'POST',
      body: JSON.stringify({ files }),
    })

    expect(await asked.json()).toEqual({ missing: [files[1]] })
    const refused = await put('', owner, JSON.stringify(harbourBenchmark({ files })))
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'files_missing' })
  })

  it.each([
    ['bytes of another name', () => files[1] ?? '', 'fLaCa knock'],
    ['a name that is none', () => 'knock.flac', 'fLaCa knock'],
  ])('is a take with %s', async (_, name, words) => {
    expect((await put(`/takes/${name()}`, owner, words)).status).toBe(400)
  })

  it('is a file that is no sound', async () => {
    const page = '<html>'
    const name = `${await sha256Hex(new TextEncoder().encode(page))}.flac`

    expect((await put(`/takes/${name}`, owner, page)).status).toBe(400)
  })

  it('is any of it on a public address', async () => {
    await push()

    const taken = await worker.request(
      `/api/v1/generation/assets/_judge-benchmark/audio/${files[0]}`,
    )
    expect(taken.status).not.toBe(200)
  })
})

describe('the cost of a look', () => {
  it('is a few rows, however many members there are', async () => {
    await push()
    const { cost, db } = countedDatabase(worker.env.STUDIO_DB)
    const many = Array.from({ length: 200 }, (_, at) =>
      worker.env.STUDIO_DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, role, createdAt, updatedAt) VALUES (?, 'M', ?, 1, 'member', 0, 0)`,
      ).bind(`many-${at}`, `many-${at}@studio.test`),
    )
    await worker.env.STUDIO_DB.batch(many)
    const { env } = worker
    const whole = env.STUDIO_DB
    Object.assign(env, { STUDIO_DB: db })
    await send('', owner).finally(() => {
      Object.assign(env, { STUDIO_DB: whole })
    })

    expect(cost.rows).toBeGreaterThan(0)
    expect(cost.rows).toBeLessThan(10)
  })
})
