/**
 * Tests for the WS-session state used by the WorkerConnections DO.
 *
 * The store owns the in-memory `workerId → session` map and the
 * (de)serialisation of session state into the WebSocket attachment so
 * the DO can recover after hibernation wake-up.
 */
import { describe, expect, it, vi } from 'vitest'
import type { WorkerCapabilities } from '../../../../shared'
import {
  rebuildSessions,
  SessionStore,
  type SessionAttachment,
  type SessionRecord,
} from './sessionStore'

function capabilities(overrides: Partial<WorkerCapabilities> = {}): WorkerCapabilities {
  return {
    machineName: 'rig',
    username: 'webber',
    agentVersion: '0.2.0',
    engine: 'synthetic',
    vramTotalGb: 24,
    vramThresholdGb: 12,
    autoEnabled: true,
    autoStart: false,
    supportedModels: ['synthetic'],
    ...overrides,
  }
}

/**
 * Lightweight fake satisfying the bits of `WebSocket` the store touches:
 * `serializeAttachment`, `deserializeAttachment`, `send`, `close`.
 * Captures every call so tests can assert.
 */
function makeFakeSocket() {
  let attachment: SessionAttachment | null = null
  const sent: string[] = []
  const closes: { code: number; reason: string }[] = []
  const ws = {
    serializeAttachment: vi.fn((v: unknown) => {
      attachment = v as SessionAttachment
    }),
    deserializeAttachment: vi.fn(() => attachment),
    send: vi.fn((data: string) => {
      sent.push(data)
    }),
    close: vi.fn((code: number, reason: string) => {
      closes.push({ code, reason })
    }),
  }
  return {
    ws: ws as unknown as WebSocket,
    raw: ws,
    sent,
    closes,
    getAttachment: () => attachment,
  }
}

describe('SessionStore', () => {
  it('starts empty', () => {
    const store = new SessionStore()
    expect(store.size()).toBe(0)
    expect(store.list()).toEqual([])
    expect(store.get('w-1')).toBeUndefined()
  })

  it('inserts a session and persists the attachment', () => {
    const store = new SessionStore()
    const socket = makeFakeSocket()
    const record: SessionRecord = {
      workerId: 'w-1',
      ws: socket.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1000,
      lastHeartbeatAt: 1000,
      authenticated: true,
      paused: false,
    }
    store.upsert(record)
    expect(store.size()).toBe(1)
    expect(store.get('w-1')).toBe(record)
    expect(socket.raw.serializeAttachment).toHaveBeenCalledOnce()
    const att = socket.getAttachment()
    expect(att?.workerId).toBe('w-1')
    expect(att?.currentJob).toBeNull()
    expect(att?.authenticated).toBe(true)
  })

  it('updates the attachment on every upsert', () => {
    const store = new SessionStore()
    const socket = makeFakeSocket()
    store.upsert({
      workerId: 'w-1',
      ws: socket.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1000,
      lastHeartbeatAt: 1000,
      authenticated: true,
      paused: false,
    })
    store.upsert({
      workerId: 'w-1',
      ws: socket.ws,
      capabilities: capabilities(),
      currentJob: { jobId: 'job-1', gameId: 'g', attempts: 0 },
      connectedAt: 1000,
      lastHeartbeatAt: 2000,
      authenticated: true,
      paused: false,
    })
    expect(socket.raw.serializeAttachment).toHaveBeenCalledTimes(2)
    expect(socket.getAttachment()?.currentJob?.jobId).toBe('job-1')
    expect(socket.getAttachment()?.lastHeartbeatAt).toBe(2000)
  })

  it('finds a record by ws reference', () => {
    const store = new SessionStore()
    const a = makeFakeSocket()
    const b = makeFakeSocket()
    store.upsert({
      workerId: 'w-a',
      ws: a.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 100,
      lastHeartbeatAt: 100,
      authenticated: true,
      paused: false,
    })
    store.upsert({
      workerId: 'w-b',
      ws: b.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 200,
      lastHeartbeatAt: 200,
      authenticated: true,
      paused: false,
    })
    expect(store.findByWs(a.ws)?.workerId).toBe('w-a')
    expect(store.findByWs(b.ws)?.workerId).toBe('w-b')
    const unknown = makeFakeSocket()
    expect(store.findByWs(unknown.ws)).toBeUndefined()
  })

  it('removes a session by workerId', () => {
    const store = new SessionStore()
    const socket = makeFakeSocket()
    store.upsert({
      workerId: 'w-1',
      ws: socket.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1000,
      lastHeartbeatAt: 1000,
      authenticated: true,
      paused: false,
    })
    expect(store.remove('w-1')).toBe(true)
    expect(store.size()).toBe(0)
    expect(store.remove('w-1')).toBe(false)
  })

  it('lists records in insertion order', () => {
    const store = new SessionStore()
    const a = makeFakeSocket()
    const b = makeFakeSocket()
    store.upsert({
      workerId: 'w-a',
      ws: a.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 100,
      lastHeartbeatAt: 100,
      authenticated: true,
      paused: false,
    })
    store.upsert({
      workerId: 'w-b',
      ws: b.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 200,
      lastHeartbeatAt: 200,
      authenticated: true,
      paused: false,
    })
    expect(store.list().map((r) => r.workerId)).toEqual(['w-a', 'w-b'])
  })

  it('exposes only authenticated, eligible workers via listEligible()', () => {
    const store = new SessionStore()
    const a = makeFakeSocket()
    const b = makeFakeSocket()
    const c = makeFakeSocket()
    store.upsert({
      workerId: 'w-auth',
      ws: a.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 100,
      lastHeartbeatAt: 100,
      authenticated: true,
      paused: false,
    })
    store.upsert({
      workerId: 'w-unauth',
      ws: b.ws,
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 200,
      lastHeartbeatAt: 200,
      authenticated: false,
      paused: false,
    })
    store.upsert({
      workerId: 'w-busy',
      ws: c.ws,
      capabilities: capabilities(),
      currentJob: { jobId: 'job-x', gameId: 'g', attempts: 0 },
      connectedAt: 300,
      lastHeartbeatAt: 300,
      authenticated: true,
      paused: false,
    })
    // listEligible() = authenticated, regardless of busy/idle — busy
    // filtering happens in pickWorkerForJob so we still surface
    // currently-claimed workers for completeness.
    expect(
      store
        .listEligible()
        .map((r) => r.workerId)
        .toSorted(),
    ).toEqual(['w-auth', 'w-busy'])
  })
})

describe('rebuildSessions', () => {
  it('returns an empty store when there are no live sockets', () => {
    const store = rebuildSessions([])
    expect(store.size()).toBe(0)
  })

  it('rehydrates a store from the WS attachments after hibernation wake-up', () => {
    const a = makeFakeSocket()
    a.raw.serializeAttachment({
      workerId: 'w-a',
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 100,
      lastHeartbeatAt: 100,
      authenticated: true,
      paused: false,
    } satisfies SessionAttachment)
    const b = makeFakeSocket()
    b.raw.serializeAttachment({
      workerId: 'w-b',
      capabilities: capabilities({ supportedModels: ['sdxl'] }),
      currentJob: { jobId: 'job-1', gameId: 'g', attempts: 0 },
      connectedAt: 200,
      lastHeartbeatAt: 250,
      authenticated: true,
      paused: false,
    } satisfies SessionAttachment)

    const store = rebuildSessions([a.ws, b.ws])
    expect(store.size()).toBe(2)
    expect(store.get('w-a')?.connectedAt).toBe(100)
    expect(store.get('w-b')?.capabilities.supportedModels).toEqual(['sdxl'])
    expect(store.get('w-b')?.currentJob?.jobId).toBe('job-1')
  })

  it('drops sockets whose attachment is missing (defensive)', () => {
    const orphan = makeFakeSocket()
    // No serializeAttachment call — deserializeAttachment returns null.
    const store = rebuildSessions([orphan.ws])
    expect(store.size()).toBe(0)
  })

  it.each([
    ['null', null],
    ['non-object', 'not-an-object'],
    ['empty workerId', { workerId: '' }],
    ['workerId wrong type', { workerId: 42 }],
    ['missing capabilities', { workerId: 'w', capabilities: null }],
    ['capabilities non-object', { workerId: 'w', capabilities: 'oops' }],
    ['missing connectedAt', { workerId: 'w', capabilities: {}, connectedAt: 'not-num' }],
    [
      'missing lastHeartbeatAt',
      {
        workerId: 'w',
        capabilities: {},
        connectedAt: 1,
        lastHeartbeatAt: 'no',
      },
    ],
    [
      'missing authenticated',
      {
        workerId: 'w',
        capabilities: {},
        connectedAt: 1,
        lastHeartbeatAt: 2,
        authenticated: 'maybe',
      },
    ],
    [
      'invalid currentJobId',
      {
        workerId: 'w',
        capabilities: {},
        connectedAt: 1,
        lastHeartbeatAt: 2,
        authenticated: true,
        paused: false,
        currentJobId: 42,
      },
    ],
  ])('drops sockets whose attachment is malformed (%s)', (_label, payload) => {
    const broken = makeFakeSocket()
    broken.raw.serializeAttachment(payload)
    const store = rebuildSessions([broken.ws])
    expect(store.size()).toBe(0)
  })

  it('accepts an attachment with explicit currentJob=null', () => {
    const valid = makeFakeSocket()
    valid.raw.serializeAttachment({
      workerId: 'w',
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1,
      lastHeartbeatAt: 2,
      authenticated: true,
      paused: false,
    } satisfies SessionAttachment)
    const store = rebuildSessions([valid.ws])
    expect(store.get('w')?.currentJob).toBeNull()
  })

  it('accepts an attachment with a populated currentJob', () => {
    const valid = makeFakeSocket()
    valid.raw.serializeAttachment({
      workerId: 'w',
      capabilities: capabilities(),
      currentJob: { jobId: 'job-1', gameId: 'g', attempts: 2 },
      connectedAt: 1,
      lastHeartbeatAt: 2,
      authenticated: true,
      paused: false,
    } satisfies SessionAttachment)
    const store = rebuildSessions([valid.ws])
    expect(store.get('w')?.currentJob?.attempts).toBe(2)
  })
})

describe('the last row write in the attachment', () => {
  const persisted = { at: 5, fingerprint: '{"machineName":"rig"}', status: 'online' as const }

  it('survives hibernation, so a woken session does not write again', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({
      workerId: 'w',
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1,
      lastHeartbeatAt: 5,
      authenticated: true,
      paused: false,
      persisted,
    } satisfies SessionAttachment)
    expect(rebuildSessions([socket.ws]).get('w')?.persisted).toEqual(persisted)
  })

  it('reads a malformed one as never written, keeping the session', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({
      workerId: 'w',
      capabilities: capabilities(),
      currentJob: null,
      connectedAt: 1,
      lastHeartbeatAt: 5,
      authenticated: true,
      persisted: { at: 'soon' },
    })
    const session = rebuildSessions([socket.ws]).get('w')
    expect(session?.workerId).toBe('w')
    expect(session?.persisted).toBeUndefined()
  })
})

describe('the latest offer time in the attachment', () => {
  const attachment = {
    workerId: 'w',
    capabilities: capabilities(),
    currentJob: null,
    connectedAt: 1,
    lastHeartbeatAt: 5,
    authenticated: true,
    paused: false,
  }

  it('survives hibernation, so round robin keeps its turns', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, lastOfferedAt: 42 } satisfies SessionAttachment)
    expect(rebuildSessions([socket.ws]).get('w')?.lastOfferedAt).toBe(42)
  })

  it('reads a missing or malformed one as never offered', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, lastOfferedAt: 'soon' })
    expect(rebuildSessions([socket.ws]).get('w')?.lastOfferedAt).toBeUndefined()
  })
})

// worker-pool.md, "Stale claims": a session settles its worker's stale claims once.
describe('the settled claims in the attachment', () => {
  const attachment = {
    workerId: 'w',
    capabilities: capabilities(),
    currentJob: null,
    connectedAt: 1,
    lastHeartbeatAt: 5,
    authenticated: true,
    paused: false,
  }

  it('survives hibernation, so a woken session does not settle again', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({
      ...attachment,
      claimsSettled: true,
    } satisfies SessionAttachment)
    expect(rebuildSessions([socket.ws]).get('w')?.claimsSettled).toBe(true)
  })

  it('reads a missing or malformed one as not settled yet', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, claimsSettled: 'yes' })
    expect(rebuildSessions([socket.ws]).get('w')?.claimsSettled).toBeUndefined()
  })
})

// worker-pool.md, "Outcomes": the models a worker refused with `model_switched_off`.
describe('the refused models in the attachment', () => {
  const attachment = {
    workerId: 'w',
    capabilities: capabilities(),
    currentJob: { jobId: 'j', gameId: 'g', attempts: 0, model: 'stable-audio-3-small-sfx' },
    connectedAt: 1,
    lastHeartbeatAt: 5,
    authenticated: true,
    paused: false,
  }

  it('survives hibernation, so a woken session still skips the refused model', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({
      ...attachment,
      refusedModels: { 'stable-audio-3-small-sfx': 1000 },
    } satisfies SessionAttachment)

    const rebuilt = rebuildSessions([socket.ws]).get('w')

    expect(rebuilt?.refusedModels).toEqual({ 'stable-audio-3-small-sfx': 1000 })
    expect(rebuilt?.currentJob?.model).toBe('stable-audio-3-small-sfx')
  })

  it('reads a malformed one as no refusals', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, refusedModels: ['stable-audio-3-small-sfx'] })

    expect(rebuildSessions([socket.ws]).get('w')?.refusedModels).toBeUndefined()
  })
})

// worker-pool.md, "Outcomes": the models a worker has no memory for (`insufficient_memory`).
describe('memory shortages in the attachment', () => {
  const attachment: SessionAttachment = {
    workerId: 'w',
    capabilities: capabilities(),
    currentJob: null,
    connectedAt: 1,
    lastHeartbeatAt: 5,
    authenticated: true,
    paused: false,
  }

  it('survive hibernation, so a woken session still waits', () => {
    const memoryShortages = { 'ace-music-v1-flash': { since: 1000, refusedAt: 2000 } }
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, memoryShortages } satisfies SessionAttachment)

    expect(rebuildSessions([socket.ws]).get('w')?.memoryShortages).toEqual(memoryShortages)
  })

  it('read as none when malformed', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, memoryShortages: ['ace-music-v1-flash'] })

    expect(rebuildSessions([socket.ws]).get('w')?.memoryShortages).toBeUndefined()
  })
})

// worker-pool.md, "A machine stays with its model".
describe('the model a worker stays with, in the attachment', () => {
  const attachment: SessionAttachment = {
    workerId: 'w',
    capabilities: capabilities(),
    currentJob: null,
    connectedAt: 1,
    lastHeartbeatAt: 5,
    authenticated: true,
    paused: false,
  }

  const wokenWith = (modelStay: unknown) => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment({ ...attachment, modelStay })
    return rebuildSessions([socket.ws]).get('w')
  }

  it('survives hibernation, so a woken session still stays with it', () => {
    const modelStay = { model: 'ace-music-v1-flash', since: 1000 }

    expect(wokenWith(modelStay)?.modelStay).toEqual(modelStay)
  })

  it('is written with the session, so it survives the hibernation after', () => {
    const socket = makeFakeSocket()
    socket.raw.serializeAttachment(attachment)
    const store = rebuildSessions([socket.ws])
    const session = store.get('w')
    if (session === undefined) throw new Error('the session was not rebuilt')
    const modelStay = { model: 'ace-music-v1-flash', since: 1000 }

    store.upsert({ ...session, modelStay })

    expect(rebuildSessions([socket.ws]).get('w')?.modelStay).toEqual(modelStay)
  })

  it.each([
    [undefined],
    ['ace-music-v1-flash'],
    [{ model: 'ace-music-v1-flash' }],
    [{ model: 1, since: 1 }],
  ])('reads %j as none, keeping the session', (modelStay) => {
    const session = wokenWith(modelStay)

    expect(session?.workerId).toBe('w')
    expect(session?.modelStay).toBeUndefined()
  })
})
