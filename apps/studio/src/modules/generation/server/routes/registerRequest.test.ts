// Rules: worker-pool.md (Joining the pool); architecture.md (What a stranger may write).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { UserCode } from '../../../../shared/agentAccess'
import { decodePendingWorkers } from '../../../../shared/types/workerDecoders'
import { registeredWorker, WORKER_WIRE } from '../../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'
import { LISTED_MOST, WAITING_MOST, WAITING_MOST_OF_A_NETWORK } from '../workerRegistrations'

let studio: StudioWorker

beforeAll(async () => {
  studio = await startStudioWorker()
})
afterAll(() => studio.dispose())
beforeEach(() => studio.env.STUDIO_DB.exec('DELETE FROM workerRegistrationRequests'))

let networks = 0
const newNetwork = () => `2001:db8:1:${(networks += 1).toString(16)}::1`

const requestOf = (over: Record<string, unknown> = {}, capabilities = {}) => ({
  installId: randomUUID(),
  registrationSecretHash: 'a'.repeat(64),
  userAgent: 'studio-worker/0.4.63',
  capabilities: {
    machineName: 'desk',
    username: 'ana',
    agentVersion: '0.4.63',
    engine: 'multi',
    vramTotalGb: 24,
    vramThresholdGb: 20,
    autoEnabled: true,
    autoStart: true,
    supportedModels: ['flux2-klein-4b'],
    ...capabilities,
  },
  ...over,
})

const ask = (body: unknown, from = newNetwork(), cf = {}) =>
  studio.request(`${WORKER_WIRE}/workers/register-request`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'cf-connecting-ip': from },
    cf,
  })

const waiting = async () =>
  studio.env.STUDIO_DB.prepare(
    "SELECT COUNT(*) AS n FROM workerRegistrationRequests WHERE status = 'pending'",
  ).first<number>('n')

/** Fills the list with requests that wait, each from a network of its own. */
const fillWith = (count: number, status = 'pending') =>
  studio.env.STUDIO_DB.batch(
    Array.from({ length: count }, (_, index) =>
      studio.env.STUDIO_DB.prepare(
        `INSERT INTO workerRegistrationRequests
           (id, installId, registrationSecretHash, machineName, username, agentVersion, engine, status, sourceNetwork)
         VALUES (?, ?, 'h', 'm', 'u', '1', 'e', ?, ?)`,
      ).bind(randomUUID(), randomUUID(), status, `network-${index}`),
    ),
  )

describe('a computer that asks to join', () => {
  it('waits for the owner, once, however often its install asks', async () => {
    const request = requestOf({ label: 'Desk' })
    const [first, second] = await Promise.all([ask(request), ask(request)])
    expect(first.status).toBe(200)
    expect(await second.json()).toEqual(await first.json())
    expect(await waiting()).toBe(1)
  })

  it.each([
    ['machine name', {}, { machineName: 'x'.repeat(256) }],
    ['user name', {}, { username: 'x'.repeat(256) }],
    ['version', {}, { agentVersion: 'x'.repeat(65) }],
    ['engine', {}, { engine: 'x'.repeat(65) }],
    ['model', {}, { supportedModels: ['x'.repeat(201)] }],
    ['number of models', {}, { supportedModels: Array(201).fill('x') }],
    ['label', { label: 'x'.repeat(256) }, {}],
    ['user agent', { userAgent: 'x'.repeat(256) }, {}],
    ['install id', { installId: 'x'.repeat(65) }, {}],
    ['secret that is no hash', { registrationSecretHash: 'x'.repeat(64) }, {}],
  ])('is refused with too long a %s', async (_, over, capabilities) => {
    expect((await ask(requestOf(over, capabilities))).status).toBe(400)
    expect(await waiting()).toBe(0)
  })

  it('is refused with a body past the ceiling', async () => {
    expect((await ask(requestOf({ more: 'x'.repeat(40_000) }))).status).toBe(413)
  })

  it('is refused while its network has the most waiting, even when all ask at once', async () => {
    const network = newNetwork()
    const asked = await Promise.all(
      Array.from({ length: WAITING_MOST_OF_A_NETWORK + 3 }, () => ask(requestOf(), network)),
    )
    expect(asked.filter((answer) => answer.status === 429)).toHaveLength(3)
    expect(await waiting()).toBe(WAITING_MOST_OF_A_NETWORK)
    expect((await ask(requestOf())).status).toBe(200)
  })

  it('is refused while too many wait, whatever their networks', async () => {
    await fillWith(WAITING_MOST)
    expect((await ask(requestOf())).status).toBe(429)
    expect(await waiting()).toBe(WAITING_MOST)
  })

  it('is counted by the /64 of its address', async () => {
    const answers = await Promise.all(
      Array.from({ length: 11 }, (_, index) => ask({}, `2001:db8:2:1::${index + 1}`)),
    )
    expect(answers.map((answer) => answer.status)).toContain(429)
  })
})

/** The owner's list, as the Machines page reads it. */
const listed = async (cookie: string) => {
  const answer = await studio.request('/api/v1/generation/workers/pending', { cookie })
  const list = decodePendingWorkers(await answer.json())
  if (!list.ok) throw new Error(JSON.stringify(list.violation))
  return list.value.pending
}

describe('the owner’s list of requests', () => {
  /** Asks to join, and answers the row the owner then reads. */
  const rowOf = async (body: unknown, cf = {}) => {
    const { requestId } = await (await ask(body, newNetwork(), cf)).json<{ requestId: string }>()
    const row = (await listed(await studio.signIn(OWNER_EMAIL))).find(({ id }) => id === requestId)
    if (!row) throw new Error('the request is not listed')
    return row
  }

  it('gives the code the program shows, read from the request itself', async () => {
    const row = await rowOf(requestOf())
    expect(row.code).toBe(await UserCode.of(row.id))
  })

  it.each([
    ['0.4.66', false],
    ['0.4.67', true],
    ['0.10.0', true],
    ['1.0.0', true],
    ['0.3.99', false],
    ['the newest', false],
  ])('knows whether version %s shows its code: %s', async (agentVersion, showsCode) => {
    expect((await rowOf(requestOf({}, { agentVersion }))).showsCode).toBe(showsCode)
  })

  it('says where it was asked from, as Cloudflare places it', async () => {
    const placed = await rowOf(requestOf(), { city: 'Utrecht', country: 'NL' })
    expect(placed.askedFrom).toBe('Utrecht, NL')
    expect((await rowOf(requestOf())).askedFrom).toBeNull()
  })

  it.each([
    ['machine name', {}, { machineName: 'Known-Box' }],
    ['label', { label: 'Known-Box' }, {}],
    ['name in other letters', {}, { machineName: ' KNOWN-BOX ' }],
    ['name with letters nobody sees', {}, { machineName: 'Known\u200b-Box' }],
    ['name in wide letters', {}, { machineName: 'Ｋnown-Box' }],
  ])('names the machine that has this %s already', async (_, over, capabilities) => {
    const { workerId } = await registeredWorker(studio, 'Known-Box')
    const row = await rowOf(requestOf(over, capabilities))
    expect(row.sameNameAs).toContainEqual({ id: workerId, machineName: 'Known-Box' })
    expect((await rowOf(requestOf())).sameNameAs).toEqual([])
  })

  it('has an end, and shows those that wait first', async () => {
    await fillWith(LISTED_MOST + 5, 'rejected')
    await ask(requestOf())
    const cookie = await studio.signIn(OWNER_EMAIL)
    const pending = await listed(cookie)
    expect(pending).toHaveLength(LISTED_MOST)
    expect(pending[0]?.status).toBe('pending')
  })
})
