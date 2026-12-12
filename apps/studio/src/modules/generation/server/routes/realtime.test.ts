import { aPlayerUid } from '../../../../shared/kernel/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { verifyStudioWsAccess } from '../../../../shared/auth/verifyStudioWsAccess'
import { StudioRealtimeWsAuth } from '../../../../shared'
import type { GraphicsEnv } from '../types'
import { forwardClientConnect } from '../WorkerConnections/doClient'
import { realtimeRoutes } from './realtime'

vi.mock('../../../../shared/auth/verifyStudioWsAccess', () => ({ verifyStudioWsAccess: vi.fn() }))
vi.mock('../WorkerConnections/doClient', () => ({ forwardClientConnect: vi.fn() }))

const mockAccess = vi.mocked(verifyStudioWsAccess)
const mockForward = vi.mocked(forwardClientConnect)

const env = { WORKER_CONNECTIONS: {} as DurableObjectNamespace } as GraphicsEnv

/** A better-auth session token: its signature carries `+`, `/` and `=`. */
const SESSION_TOKEN = 'U2Vzc2lvblRva2VuT2ZUaGlydHlUd29DaGFy.c2ln+bmF0/dXJl='

const upgrade = (protocols: string[] | null) =>
  realtimeRoutes.request(
    '/realtime',
    {
      headers: {
        Upgrade: 'websocket',
        ...(protocols ? { 'Sec-WebSocket-Protocol': protocols.join(', ') } : {}),
      },
    },
    env,
  )

describe('GET /realtime', () => {
  afterEach(() => vi.clearAllMocks())

  it('answers 400 to a request that is not a websocket upgrade', async () => {
    const response = await realtimeRoutes.request('/realtime', {}, env)

    expect(response.status).toBe(400)
  })

  it('verifies the session token the browser percent-encoded, then forwards the upgrade', async () => {
    mockAccess.mockResolvedValue({ ok: true, uid: aPlayerUid('operator') })
    mockForward.mockResolvedValue(new Response(null, { status: 200 }))

    const response = await upgrade(StudioRealtimeWsAuth.buildProtocols(SESSION_TOKEN))

    expect(response.status).toBe(200)
    expect(mockAccess).toHaveBeenCalledWith(env, SESSION_TOKEN)
    expect(mockForward).toHaveBeenCalledTimes(1)
  })

  it('asks with no token when only the marker is offered', async () => {
    mockAccess.mockResolvedValue({ ok: false, reason: 'authentication required' })

    const response = await upgrade(StudioRealtimeWsAuth.buildProtocols(null))

    expect(response.status).toBe(401)
    expect(mockAccess).toHaveBeenCalledWith(env, undefined)
    expect(mockForward).not.toHaveBeenCalled()
  })

  it('answers 503 to a retryable refusal, so the dashboard backs off and retries', async () => {
    mockAccess.mockResolvedValue({
      ok: false,
      reason: 'studio temporarily unavailable',
      retryable: true,
    })

    const response = await upgrade(StudioRealtimeWsAuth.buildProtocols(SESSION_TOKEN))

    expect(response.status).toBe(503)
  })
})
