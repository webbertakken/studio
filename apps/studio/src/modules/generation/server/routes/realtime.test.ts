// The browser's realtime socket (architecture.md, Realtime): a member's session opens it; nobody
// else's request reaches the Durable Object.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StudioAccess } from '../../../../server/auth/studioAccess'
import { resolveStudioAccess } from '../../../../server/auth/studioAccess'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { GraphicsEnv } from '../types'
import { forwardClientConnect } from '../WorkerConnections/doClient'
import { realtimeRoutes } from './realtime'

vi.mock('../../../../server/auth/studioAccess', () => ({ resolveStudioAccess: vi.fn() }))
vi.mock('../WorkerConnections/doClient', () => ({ forwardClientConnect: vi.fn() }))

const mockAccess = vi.mocked(resolveStudioAccess)
const mockForward = vi.mocked(forwardClientConnect)

const env = { WORKER_CONNECTIONS: {} } as GraphicsEnv

const MEMBER: StudioAccess = {
  ok: true,
  uid: aPlayerUid('member-1'),
  email: 'ana@studio.test',
  displayName: 'Ana',
  role: 'member',
  actor: { kind: 'person', uid: aPlayerUid('member-1'), label: 'Ana', tokenId: null },
}

const upgrade = () =>
  realtimeRoutes.request('/realtime', { headers: { Upgrade: 'websocket', cookie: 's=1' } }, env)

describe('GET /realtime', () => {
  afterEach(() => vi.clearAllMocks())

  it('answers 400 to a request that is not a websocket upgrade', async () => {
    const response = await realtimeRoutes.request('/realtime', {}, env)

    expect(response.status).toBe(400)
  })

  it("opens a member's socket through to the Durable Object", async () => {
    mockAccess.mockResolvedValue(MEMBER)
    mockForward.mockResolvedValue(new Response(null, { status: 200 }))

    const response = await upgrade()

    expect(response.status).toBe(200)
    expect(mockForward).toHaveBeenCalledTimes(1)
  })

  it('refuses a signed-out upgrade with 401 and forwards nothing', async () => {
    mockAccess.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Sign in first',
      code: 'signed_out',
    })

    const response = await upgrade()

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Sign in first', code: 'signed_out' })
    expect(mockForward).not.toHaveBeenCalled()
  })
})
