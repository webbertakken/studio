// @vitest-environment node
// Rules: worker-pool.md, Lending. The routes and D1 are the real ones; the road only notes who is led to it.
import { createHash, createHmac } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  registeredWorker,
  WORKER_WIRE,
  type WorkerCredentials,
} from '../../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startMemoryStudio,
} from '../../../../test/worker/studioWorker'
import { agentOf, joinTeam } from '../../../audition/server/auditionGame.fixture'

const API = '/api/v1/generation'

/** Which roads were entered or left, by whom. */
let asked: { road: string; method: string; end: string | null; worker: string | null }[] = []
let isBroken = false
const LENDING_ROAD = {
  idFromName: (name: string) => name,
  get: (road: string) => ({
    fetch: async (_: string, init: RequestInit = {}) => {
      if (isBroken) throw new Error('the object restarts')
      const headers = new Headers(init.headers)
      asked.push({
        road,
        method: init.method ?? 'GET',
        end: headers.get('X-Road-End'),
        worker: headers.get('X-Worker-Id'),
      })
      return new Response('entered')
    },
  }),
} as unknown as DurableObjectNamespace

/** No machine is there: only what the studio keeps of one counts here. */
const WORKER_CONNECTIONS = {
  idFromName: (name: string) => name,
  get: () => ({ fetch: async () => Response.json({ workers: [] }) }),
} as unknown as DurableObjectNamespace

/** The pass as a studio-worker makes it of its own token. */
const passOf = ({ authToken }: WorkerCredentials): string =>
  createHmac('sha256', createHash('sha256').update(authToken).digest('hex'))
    .update('studio-worker lending pass v1')
    .digest('hex')

let studio: StudioWorker
let owner = ''
let jj: WorkerCredentials
let main: WorkerCredentials

beforeAll(async () => {
  studio = await startMemoryStudio({ LENDING_ROAD, WORKER_CONNECTIONS })
  owner = await studio.signIn(OWNER_EMAIL)
  jj = await registeredWorker(studio, 'JJ-PC')
  main = await registeredWorker(studio, 'PCWebber')
})
afterAll(() => studio.dispose())
beforeEach(async () => {
  isBroken = false
  await letLend(jj, null)
  asked = []
})

const put = (path: string, body: unknown, headers: Record<string, string> = { cookie: owner }) =>
  studio.request(`${API}${path}`, { method: 'PUT', body: JSON.stringify(body), headers })
const letLend = (lender: WorkerCredentials, to: WorkerCredentials | null) =>
  put(`/workers/${lender.workerId}/lending`, { mayLendTo: to?.workerId ?? null })
const enter = (who: WorkerCredentials, end: string, pass = passOf(who), upgrade = 'websocket') =>
  studio.request(`${WORKER_WIRE}/workers/${who.workerId}/lending/${end}`, {
    headers: { authorization: `Bearer ${pass}`, upgrade },
  })

describe('whom a machine may lend its processor to', () => {
  it('is no machine, until the owner of the studio says so on its card', async () => {
    const shown = async () => {
      const answer = await studio.request(`${API}/workers`, { cookie: owner })
      const { workers } = await answer.json<{ workers: { id: string; mayLendTo?: string }[] }>()
      return workers.find(({ id }) => id === jj.workerId)?.mayLendTo
    }
    expect(await shown()).toBeUndefined()
    expect((await letLend(jj, main)).status).toBe(200)
    expect(await shown()).toBe(main.workerId)
  })

  it('is said by no agent, no other member and no machine', async () => {
    const body = { mayLendTo: main.workerId }
    const path = `/workers/${jj.workerId}/lending`
    const maker = await joinTeam(studio, owner, 'maker@studio.test')
    const agent = await agentOf(studio, owner)
    expect((await put(path, body, { cookie: maker.cookie })).status).toBe(403)
    expect((await put(path, body, agent.headers)).status).toBe(403)
    expect((await put(path, body, { authorization: `Bearer ${jj.authToken}` })).status).toBe(401)
    expect((await enter(jj, 'lend')).status).toBe(403)
  })

  it('is another machine that the studio knows', async () => {
    const path = `/workers/${jj.workerId}/lending`
    for (const mayLendTo of [jj.workerId, 7, undefined]) {
      expect((await put(path, { mayLendTo })).status).toBe(400)
    }
    expect((await put(path, { mayLendTo: 'nobody' })).status).toBe(404)
    expect((await put('/workers/nobody/lending', { mayLendTo: null })).status).toBe(404)
  })
})

describe('the road', () => {
  it('is entered by a lender and its main, each by its own pass', async () => {
    await letLend(jj, main)
    for (const [who, end] of [
      [jj, 'lend'],
      [main, 'main'],
      [main, 'main/one-of-them'],
    ] as const) {
      expect((await enter(who, end)).status).toBe(200)
    }
    const road = main.workerId
    expect(asked).toEqual([
      { road, method: 'GET', end: 'lend', worker: jj.workerId },
      { road, method: 'GET', end: 'main', worker: main.workerId },
      { road, method: 'GET', end: 'main/one-of-them', worker: main.workerId },
    ])
  })

  it('is closed to everybody else', async () => {
    // Nobody lends yet.
    expect(await (await enter(jj, 'lend')).json()).toMatchObject({ code: 'not-allowed' })
    expect(await (await enter(main, 'main')).json()).toMatchObject({ code: 'nobody-lends' })
    await letLend(jj, main)
    // The token itself is no pass, nor is another's, and a pass is no token.
    expect((await enter(jj, 'lend', jj.authToken)).status).toBe(401)
    expect((await enter(jj, 'lend', passOf(main))).status).toBe(401)
    const probe = `${WORKER_WIRE}/workers/${jj.workerId}/probe`
    const asToken = { headers: { authorization: `Bearer ${passOf(jj)}` } }
    expect((await studio.request(probe, asToken)).status).toBe(401)
    // A lender is no main, and a main no lender.
    expect((await enter(jj, 'main')).status).toBe(403)
    expect((await enter(main, 'lend')).status).toBe(403)
    for (const [who, end] of [
      [jj, 'lend'],
      [main, 'main'],
    ] as const) {
      expect((await enter(who, end, passOf(who), 'h2c')).status).toBe(400)
    }
    expect(asked).toEqual([])
  })

  it('is left by a machine that may lend no more, or to another', async () => {
    await letLend(jj, main)
    await letLend(jj, main)
    expect(asked).toEqual([])
    await letLend(jj, null)
    expect(asked).toEqual([
      { road: main.workerId, method: 'DELETE', end: null, worker: jj.workerId },
    ])
    expect((await enter(jj, 'lend')).status).toBe(403)
    // It can open nothing new, whatever became of what it had open.
    await letLend(jj, main)
    isBroken = true
    expect((await letLend(jj, null)).status).toBe(200)
  })

  it('is left by a machine that is removed, and leads to none that is', async () => {
    const [lender, other] = [
      await registeredWorker(studio, 'Attic'),
      await registeredWorker(studio, 'Cellar'),
    ]
    await letLend(lender, main)
    await letLend(other, lender)
    const remove = (who: WorkerCredentials) =>
      studio.request(`${API}/workers/${who.workerId}`, { method: 'DELETE', cookie: owner })
    expect((await remove(lender)).status).toBe(200)
    expect(asked).toEqual([
      { road: main.workerId, method: 'DELETE', end: null, worker: lender.workerId },
    ])
    expect((await enter(other, 'lend')).status).toBe(403)
    await remove(other)
  })
})
