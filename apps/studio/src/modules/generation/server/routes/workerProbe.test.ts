// Rules: DECISIONS.md, the split (worker relocation): a worker proves its token at a new host
// before it moves there.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  registeredWorker,
  WORKER_WIRE,
  type WorkerCredentials,
} from '../../../../test/worker/registeredWorker'
import { type StudioWorker, startStudioWorker } from '../../../../test/worker/studioWorker'

let studio: StudioWorker
let credentials: WorkerCredentials

const probe = (workerId: string, token: string) =>
  studio.request(`${WORKER_WIRE}/workers/${workerId}/probe`, {
    headers: { authorization: `Bearer ${token}` },
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  credentials = await registeredWorker(studio, 'probe')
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
