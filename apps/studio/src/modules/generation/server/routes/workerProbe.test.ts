// Rules: DECISIONS.md, the split (worker relocation): a worker proves its token at a new host
// before it moves there.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const WIRE = '/graphics/api'

let studio: StudioWorker
let credentials: { workerId: string; authToken: string }

/** Register a worker as an install does, approve it as the owner, and read its credentials. */
const registered = async () => {
  const secret = randomBytes(32).toString('hex')
  const request = await studio.request(`${WIRE}/workers/register-request`, {
    method: 'POST',
    body: JSON.stringify({
      installId: randomUUID(),
      registrationSecretHash: createHash('sha256').update(secret).digest('hex'),
      label: 'probe test',
      userAgent: 'probe-test',
      capabilities: {
        machineName: 'probe',
        username: 'probe',
        agentVersion: '0.0.0',
        engine: 'fake',
        vramTotalGb: 8,
        vramThresholdGb: 8,
        autoEnabled: true,
        autoStart: true,
        supportedModels: [],
      },
    }),
  })
  const { requestId } = await request.json<{ requestId: string }>()
  const cookie = await studio.signIn(OWNER_EMAIL)
  await studio.request(`/api/v1/generation/workers/pending/${requestId}/approve`, {
    method: 'POST',
    cookie,
    body: '{}',
  })
  const poll = await studio.request(`${WIRE}/workers/register-requests/${requestId}`, {
    headers: { authorization: `Bearer ${secret}` },
  })
  return poll.json<{ workerId: string; authToken: string }>()
}

const probe = (workerId: string, token: string) =>
  studio.request(`${WIRE}/workers/${workerId}/probe`, {
    headers: { authorization: `Bearer ${token}` },
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  credentials = await registered()
})

afterAll(async () => {
  await studio.dispose()
})

describe('the worker probe', () => {
  it('answers a worker its own id when its token is right', async () => {
    const response = await probe(credentials.workerId, credentials.authToken)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ workerId: credentials.workerId })
  })

  it('refuses a wrong token and an unknown worker, so a worker never moves to a host that does not know it', async () => {
    expect((await probe(credentials.workerId, 'wrong')).status).toBe(401)
    expect((await probe('no-such-worker', credentials.authToken)).status).toBe(404)
  })
})
