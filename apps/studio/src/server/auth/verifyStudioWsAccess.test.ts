import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayerUid } from '../../shared/kernel'
import { StudioSessionRefusals } from '../../shared/kernel'
import {
  installTelemetrySink,
  type TelemetrySinkHandle,
  anyString,
  aPlayerUid,
} from '../../shared/kernel/testing'
import { verifyOperatorSession, type OperatorSessionVerdict } from './operatorSession'
import { adminPermissions, creatorPermissions } from './permissionFixtures'
import type { StudioAuthEnv } from './types'
import { verifyStudioWsAccess } from './verifyStudioWsAccess'

vi.mock('./operatorSession', () => ({ verifyOperatorSession: vi.fn() }))
const mockVerify = vi.mocked(verifyOperatorSession)

const env = (overrides: Partial<StudioAuthEnv> = {}): StudioAuthEnv => ({
  STUDIO_DB: {} as D1Database,
  GAME_SYNC_TOKEN: 'sync-secret',
  ...overrides,
})

let uidSequence = 0
/** A uid no earlier test has cached permissions for. */
const freshUid = (): PlayerUid => aPlayerUid(`ws-user-${++uidSequence}`)

const operator = (uid: PlayerUid): OperatorSessionVerdict => ({
  kind: 'operator',
  identity: { uid, name: 'Op', email: null, picture: null, signInProvider: 'google.com' },
})

function servePermissions(answer: unknown[] | { status: number }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Array.isArray(answer) ? Response.json(answer) : new Response('nope', answer),
    ),
  )
}

describe('verifyStudioWsAccess', () => {
  let telemetrySink: TelemetrySinkHandle

  beforeEach(() => {
    vi.clearAllMocks()
    telemetrySink = installTelemetrySink()
  })

  afterEach(() => {
    telemetrySink.uninstall()
    vi.unstubAllGlobals()
  })

  it('allows the platform owner under dev BYPASS_AUTH without a token', async () => {
    const result = await verifyStudioWsAccess(
      env({ MODE: 'development', BYPASS_AUTH: 'true' }),
      undefined,
    )
    expect(result.ok).toBe(true)
  })

  it('rejects when no token is supplied', async () => {
    const result = await verifyStudioWsAccess(env(), undefined)
    expect(result).toEqual({ ok: false, reason: anyString() })
    expect(mockVerify).not.toHaveBeenCalled()
  })

  it('rejects a session the API refuses, and says so on the websocket channel', async () => {
    mockVerify.mockResolvedValue({ kind: 'refused', refusal: StudioSessionRefusals.invalidSession })

    const result = await verifyStudioWsAccess(env(), 'stale-token')

    expect(result).toEqual({ ok: false, reason: 'invalid or expired token' })
    telemetrySink.expectTelemetry({
      scope: 'studioAccess',
      message: 'Operator token refused',
      fieldsContaining: { channel: 'websocket' },
    })
  })

  it('rejects an agent token: the realtime channel serves the dashboard only', async () => {
    const result = await verifyStudioWsAccess(env(), 'msa_agent-token')

    expect(result.ok).toBe(false)
    expect(mockVerify).not.toHaveBeenCalled()
  })

  it('rejects a signed-in user with no studio role', async () => {
    mockVerify.mockResolvedValue(operator(freshUid()))
    servePermissions([])
    const result = await verifyStudioWsAccess(env(), 'good-token')
    expect(result).toEqual({ ok: false, reason: 'no studio role' })
  })

  it('allows a creator and an admin', async () => {
    const creatorUid = freshUid()
    mockVerify.mockResolvedValue(operator(aPlayerUid(creatorUid)))
    servePermissions(creatorPermissions('findTheDifferences'))
    expect(await verifyStudioWsAccess(env(), 'good-token')).toEqual({ ok: true, uid: creatorUid })

    const adminUid = freshUid()
    mockVerify.mockResolvedValue(operator(aPlayerUid(adminUid)))
    servePermissions(adminPermissions())
    expect(await verifyStudioWsAccess(env(), 'good-token')).toEqual({ ok: true, uid: adminUid })
  })

  it('flags a session the API cannot verify as retryable', async () => {
    mockVerify.mockResolvedValue({ kind: 'unavailable' })
    const result = await verifyStudioWsAccess(env(), 'good-token')
    expect(result).toEqual({ ok: false, reason: anyString(), retryable: true })
  })

  it('flags a failed permissions lookup with nothing cached as retryable', async () => {
    mockVerify.mockResolvedValue(operator(freshUid()))
    servePermissions({ status: 500 })
    const result = await verifyStudioWsAccess(env(), 'good-token')
    expect(result).toEqual({ ok: false, reason: anyString(), retryable: true })
  })
})
