// Rules: worker-pool.md, `DELETE /workers/:id`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StudioAuditEntry } from '../../../../shared/agentAccess/wire'
import {
  registeredWorker,
  WORKER_WIRE,
  type WorkerCredentials,
} from '../../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

let studio: StudioWorker
let owner: string
let leaving: WorkerCredentials
let staying: WorkerCredentials

const remove = (workerId: string, cookie?: string) =>
  studio.request(`/api/v1/generation/workers/${workerId}`, {
    method: 'DELETE',
    ...(cookie === undefined ? {} : { cookie }),
  })

const probe = async ({ workerId, authToken }: WorkerCredentials) => {
  const response = await studio.request(`${WORKER_WIRE}/workers/${workerId}/probe`, {
    headers: { authorization: `Bearer ${authToken}` },
  })
  return response.status
}

const removals = async () => {
  const response = await studio.request('/api/v1/agents/audit?scope=all', { cookie: owner })
  const { entries } = await response.json<{ entries: StudioAuditEntry[] }>()
  return entries.filter((entry) => entry.action === 'workerRemoved')
}

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  leaving = await registeredWorker(studio, 'bb-c9')
  staying = await registeredWorker(studio, 'PCWebber')
})

afterAll(async () => {
  await studio.dispose()
})

describe('removing a machine', () => {
  it('refuses anyone who is not signed in, and keeps the machine', async () => {
    expect((await remove(leaving.workerId)).status).toBe(401)
    expect(await probe(leaving)).toBe(200)
    expect(await removals()).toEqual([])
  })

  it('takes that one machine out, and records who did it', async () => {
    const response = await remove(leaving.workerId, owner)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, releasedJobIds: [] })
    expect(await probe(leaving)).toBe(404)
    expect(await probe(staying)).toBe(200)
    expect(await removals()).toEqual([
      expect.objectContaining({
        actorKind: 'person',
        target: `worker:${leaving.workerId}`,
        detail: { machineName: 'bb-c9', releasedJobs: 0 },
      }),
    ])
  })

  it('answers that a machine already gone is not found, and records nothing more', async () => {
    expect((await remove(leaving.workerId, owner)).status).toBe(404)
    expect(await removals()).toHaveLength(1)
  })
})
