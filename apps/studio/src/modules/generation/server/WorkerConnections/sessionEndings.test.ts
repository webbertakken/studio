// Rules: worker-pool.md ("A job in flight across a reconnect"): a hello waits for the end of the session before it.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionEndings, type SessionEnd } from './sessionEndings'
import { emptyCapabilities, type SessionRecord, SessionStore } from './sessionStore'
import { makeFakeWs } from './test/testHarness'

const GONE: SessionEnd = { reason: 'worker disconnected', isLost: true }

const sessionOf = (workerId: string, authenticated = true): SessionRecord => ({
  workerId,
  ws: makeFakeWs().ws,
  capabilities: emptyCapabilities(workerId),
  currentJob: null,
  connectedAt: 1_000,
  lastHeartbeatAt: 5_000,
  authenticated,
  paused: false,
})

let store: SessionStore
const releaseHeldJob = vi.fn(async (_session: SessionRecord, _how: SessionEnd) => undefined)
const persistLastSeen = vi.fn(async (_workerId: string, _at: number) => undefined)
let endings: SessionEndings

beforeEach(() => {
  vi.clearAllMocks()
  store = new SessionStore()
  endings = new SessionEndings({ store: () => store, releaseHeldJob, persistLastSeen })
})

/** Whether `workerId`'s previous session is written off by now. */
const isWritten = async (workerId: string): Promise<boolean> => {
  const waited = Symbol('waited')
  const first = await Promise.race([
    endings.written(workerId),
    new Promise((resolve) => setImmediate(resolve, waited)),
  ])
  return first !== waited
}

describe('the end of a session', () => {
  it('gives its job up, writes when it was last heard and leaves the store', async () => {
    const session = sessionOf('w-1')
    store.upsert(session)

    await endings.end(session, GONE)

    expect(releaseHeldJob).toHaveBeenCalledExactlyOnceWith(session, GONE)
    expect(persistLastSeen).toHaveBeenCalledExactlyOnceWith('w-1', 5_000)
    expect(store.size()).toBe(0)
  })

  it('writes nothing for a socket that never said hello', async () => {
    await endings.end(sessionOf('w-1', false), GONE)

    expect(persistLastSeen).not.toHaveBeenCalled()
  })

  it('leaves a newer session of the same worker', async () => {
    const newer = sessionOf('w-1')
    store.upsert(newer)

    await endings.end(sessionOf('w-1'), GONE)

    expect(store.get('w-1')).toBe(newer)
  })
})

describe('a hello that waits', () => {
  it('goes on once the session before it is written off', async () => {
    const release = Promise.withResolvers<undefined>()
    releaseHeldJob.mockReturnValueOnce(release.promise)
    const ending = endings.end(sessionOf('w-1'), GONE)
    expect(await isWritten('w-1')).toBe(false)
    expect(await isWritten('w-2')).toBe(true)

    release.resolve(undefined)
    await ending

    expect(await isWritten('w-1')).toBe(true)
  })

  it('goes on when that fails, which its end raises', async () => {
    releaseHeldJob.mockRejectedValueOnce(new Error('D1 busy'))
    const ending = endings.end(sessionOf('w-1'), GONE)

    await expect(endings.written('w-1')).resolves.toBeUndefined()
    await expect(ending).rejects.toThrow('D1 busy')
  })

  it('waits for the last of two sessions, though the first ends later', async () => {
    const first = Promise.withResolvers<undefined>()
    const second = Promise.withResolvers<undefined>()
    releaseHeldJob.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const endingFirst = endings.end(sessionOf('w-1'), GONE)
    const endingSecond = endings.end(sessionOf('w-1'), GONE)

    first.resolve(undefined)
    await endingFirst
    expect(await isWritten('w-1')).toBe(false)

    second.resolve(undefined)
    await endingSecond
    expect(await isWritten('w-1')).toBe(true)
  })
})
