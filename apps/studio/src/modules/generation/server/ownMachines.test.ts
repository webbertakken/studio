// Rules: worker-pool.md, Own machines: a sound for a game that is not public is made on its maker's own machines, or it
// waits and says why. The routes, the dispatcher and D1 are the real ones; only the sockets are not.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
import type { GlobalJobView } from '../../../shared/types/worker'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import { registeredWorker } from '../../../test/worker/registeredWorker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, joinTeam } from '../../audition/server/auditionGame.fixture'
import type { GraphicsEnv } from './types'
import { notificationRoutes } from './WorkerConnections/notificationRoutes'
import { WorkerConnectionsOrchestrator } from './WorkerConnections/orchestrator'
import { createRepository } from './WorkerConnections/repository'
import {
  capabilities,
  failFrame,
  heartbeatFrame,
  helloFrame,
  makeFakeDoState,
  makeFakeWs,
  parseFrames,
} from './WorkerConnections/test/testHarness'

const API = '/api/v1/generation'
/** What a machine says of itself: another's may well say the owner's name. */
const soundsOn = (machineName: string) =>
  capabilities({ machineName, taskKinds: ['sound'], username: 'owner' })

type Who = { readonly cookie?: string; readonly headers?: Record<string, string> }

let studio: StudioWorker
let orchestrator: WorkerConnectionsOrchestrator
let telemetry: TelemetrySinkHandle
let owner: Who & { readonly id: string }
let friend: Who & { readonly id: string }

beforeAll(async () => {
  telemetry = installTelemetrySink()
  const hub = {
    idFromName: () => 'global',
    get: () => ({
      fetch: async (url: string, init: RequestInit) =>
        notificationRoutes(orchestrator).fetch(new Request(url, init)),
    }),
  } as unknown as DurableObjectNamespace
  // More machines join here within a minute than one address may ask for.
  const REGISTER_REQUEST_RATE_LIMIT = { limit: async () => ({ success: true }) }
  studio = await startStudioWorker({ WORKER_CONNECTIONS: hub, REGISTER_REQUEST_RATE_LIMIT })
  const cookie = await studio.signIn(OWNER_EMAIL)
  const { id } = await (await studio.request('/api/v1/me', { cookie })).json<{ id: string }>()
  owner = { cookie, id }
  friend = await joinTeam(studio, cookie, 'friend@studio.test')
})

beforeEach(async () => {
  await studio.env.STUDIO_DB.batch([
    studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs'),
    studio.env.STUDIO_DB.prepare('DELETE FROM studioWorkers'),
  ])
  orchestrator = new WorkerConnectionsOrchestrator({
    state: makeFakeDoState().state,
    env: studio.env as GraphicsEnv,
    repository: createRepository(createGraphicsDatabase(studio.env.STUDIO_DB)),
    maxAttempts: 3,
  })
})

afterAll(() => studio.dispose())

const give = (workerId: string, uid: string | null, who: Who = owner) =>
  studio.request(`${API}/workers/${workerId}/owner`, {
    method: 'PUT',
    ...who,
    body: JSON.stringify({ uid }),
  })

/** A machine that joins and connects; whose it is, only the studio's owner says. */
const machine = async (name: string, uid?: string) => {
  const { workerId, authToken } = await registeredWorker(studio, name)
  if (uid !== undefined) expect((await give(workerId, uid)).status).toBe(200)
  const { ws, sent } = makeFakeWs()
  await orchestrator.connect(ws, workerId)
  await orchestrator.handleWebSocketMessage(ws, helloFrame(authToken, soundsOn(name)))
  const offers = (): readonly string[] =>
    parseFrames(sent).flatMap((frame) =>
      frame.type === 'offer' ? [(frame.claim as { jobId: string }).jobId] : [],
    )
  const beats = () => orchestrator.handleWebSocketMessage(ws, heartbeatFrame(soundsOn(name)))
  const fails = (jobId: string) =>
    orchestrator.handleWebSocketMessage(ws, failFrame(jobId, 'the model broke', true))
  return { workerId, offers, beats, fails }
}

const queue = async (projectId: string, who: Who = owner): Promise<string> => {
  const response = await studio.request(`${API}/jobs/create`, {
    method: 'POST',
    ...who,
    body: JSON.stringify({
      projectId,
      model: 'stable-audio-3-small-sfx',
      task: { kind: 'sound', prompt: 'A rope on planks', seconds: 1, seed: 1 },
    }),
  })
  expect(response.status).toBe(201)
  return (await response.json<{ id: string }>()).id
}

const waitsFor = async (id: string) => {
  const one = await studio.request(`${API}/jobs/${id}`, owner)
  const { waitsFor: said } = await one.json<{ waitsFor?: string }>()
  const listed = await studio.request(`${API}/jobs/all`, owner)
  const { jobs } = await listed.json<{ jobs: GlobalJobView[] }>()
  expect(jobs.find((job) => job.id === id)?.waitsFor).toBe(said)
  return said
}

describe('a private sound', () => {
  it('goes to its maker’s machine, whoever’s turn it is', async () => {
    const theirs = await machine('friend-pc', friend.id)
    const nobodys = await machine('desk')
    const own = await machine('studio-pc', owner.id)
    const id = await queue('audition', await agentOf(studio, owner.cookie!))
    await vi.waitFor(() => expect(own.offers()).toEqual([id]))
    expect([...theirs.offers(), ...nobodys.offers()]).toEqual([])
    const decisions = telemetry.entries.map((entry) => JSON.stringify(entry)).join('\n')
    expect(decisions).toContain('not a machine of its maker')
  })

  it('waits when none is known as its maker’s, says so, and starts once one is', async () => {
    const desk = await machine('desk')
    const theirs = await machine('friend-pc', friend.id)
    const id = await queue('audition')
    for (const other of [desk, theirs]) await other.beats()
    expect([...desk.offers(), ...theirs.offers()]).toEqual([])
    expect(await waitsFor(id)).toContain('no machine is known as yours yet')

    await give(desk.workerId, owner.id)
    expect(await waitsFor(id)).toBe('Waits for a machine of your own: desk.')
    await theirs.beats()
    await desk.beats()
    expect(theirs.offers()).toEqual([])
    expect(desk.offers()).toEqual([id])
    expect(await waitsFor(id)).toBeUndefined()
  })

  it('is refused by the claim itself, for every machine but its maker’s', async () => {
    const id = await queue('audition')
    const repository = createRepository(createGraphicsDatabase(studio.env.STUDIO_DB))
    const claims = async (workerId: string) =>
      repository.claimJobForWorker({ gameId: 'audition', jobId: id, workerId })
    const { workerId: nobodys } = await registeredWorker(studio, 'desk')
    const { workerId: theirs } = await registeredWorker(studio, 'friend-pc')
    await give(theirs, friend.id)
    expect([await claims(nobodys), await claims(theirs), await claims('no-such')]).toEqual([
      false,
      false,
      false,
    ])
    await give(nobodys, owner.id)
    expect(await claims(nobodys)).toBe(true)
  })

  it('holds up no other job behind it', async () => {
    const theirs = await machine('friend-pc', friend.id)
    await queue('audition')
    await theirs.beats()
    const shared = await queue('harbour')
    await vi.waitFor(() => expect(theirs.offers()).toEqual([shared]))
    expect(await waitsFor(shared)).toBeUndefined()

    await theirs.fails(shared)
    await theirs.beats()
    expect(theirs.offers()).toEqual([shared, shared])
  })

  it('is tried again on the same machine when only others’ machines are left', async () => {
    const own = await machine('studio-pc', owner.id)
    const theirs = await machine('friend-pc', friend.id)
    const id = await queue('audition')
    await vi.waitFor(() => expect(own.offers()).toEqual([id]))
    await own.fails(id)
    await own.beats()
    expect(own.offers()).toEqual([id, id])
    expect(theirs.offers()).toEqual([])
  })
})

describe('whose a machine is', () => {
  it('is said by the studio’s owner alone, no agent, for a member and a machine that are there', async () => {
    const { workerId } = await registeredWorker(studio, 'desk')
    const statusOf = async (answer: ReturnType<typeof give>) => (await answer).status
    expect(await statusOf(give(workerId, friend.id, friend))).toBe(403)
    expect(await statusOf(give(workerId, owner.id, await agentOf(studio, owner.cookie!)))).toBe(403)
    expect(await statusOf(give(workerId, 'nobody'))).toBe(404)
    expect(await statusOf(give('no-such', owner.id))).toBe(404)
    const wrong = await studio.request(`${API}/workers/${workerId}/owner`, {
      method: 'PUT',
      ...owner,
      body: '{}',
    })
    expect(wrong.status).toBe(400)

    const shown = async () => {
      const listed = await studio.request(`${API}/workers`, owner)
      const { workers } = await listed.json<{ workers: { id: string; ownerUid?: string }[] }>()
      return workers.find((one) => one.id === workerId)?.ownerUid
    }
    expect(await shown()).toBeUndefined()
    expect(await statusOf(give(workerId, owner.id))).toBe(200)
    expect(await shown()).toBe(owner.id)
    expect(await statusOf(give(workerId, null))).toBe(200)
    expect(await shown()).toBeUndefined()
  })
})
