// Rules: worker-pool.md (Joining the pool); architecture.md (What a stranger may write).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WORKER_WIRE } from '../../../../test/worker/registeredWorker'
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

const ask = (body: unknown, from = newNetwork()) =>
  studio.request(`${WORKER_WIRE}/workers/register-request`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'cf-connecting-ip': from },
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

describe('the owner’s list of requests', () => {
  it('has an end, and shows those that wait first', async () => {
    await fillWith(LISTED_MOST + 5, 'rejected')
    await ask(requestOf())
    const cookie = await studio.signIn(OWNER_EMAIL)
    const answer = await studio.request('/api/v1/generation/workers/pending', { cookie })
    const { pending } = await answer.json<{ pending: { status: string }[] }>()
    expect(pending).toHaveLength(LISTED_MOST)
    expect(pending[0]?.status).toBe('pending')
  })
})
