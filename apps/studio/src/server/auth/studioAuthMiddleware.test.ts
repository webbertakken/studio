import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayerUid } from '../../shared/kernel'
import { Permission, PLATFORM_OWNER_UID, StudioSessionRefusals } from '../../shared/kernel'
import {
  installTelemetrySink,
  type TelemetrySinkHandle,
  objectContaining,
  aPlayerUid,
} from '../../shared/kernel/testing'
import { verifyOperatorSession, type OperatorSessionVerdict } from './operatorSession'
import { adminPermissions, creatorPermissions } from './permissionFixtures'
import { PERMISSIONS_CACHE_TTL_MS } from './permissionsLookup'
import { studioAuthMiddleware } from './studioAuthMiddleware'
import type { StudioAuthContext, StudioAuthEnv } from './types'

vi.mock('./operatorSession', () => ({ verifyOperatorSession: vi.fn() }))
const mockVerify = vi.mocked(verifyOperatorSession)

function createApp() {
  return new Hono<{ Bindings: StudioAuthEnv; Variables: StudioAuthContext['Variables'] }>()
    .use('*', studioAuthMiddleware)
    .get('/test', (c) =>
      c.json({
        uid: c.get('uid'),
        email: c.get('email'),
        displayName: c.get('displayName'),
        permissions: c.get('permissions'),
        actor: c.get('actor'),
      }),
    )
}

/** A development studio: no sync token, as the development API asks for none. */
const developmentEnv: StudioAuthEnv = { STUDIO_DB: {} as D1Database }

const env: StudioAuthEnv = { ...developmentEnv, GAME_SYNC_TOKEN: 'sync-secret' }

let uidSequence = 0
/** A uid no earlier test has cached permissions for. */
const freshUid = (): PlayerUid => aPlayerUid(`user-${++uidSequence}`)

const operatorVerdict = (
  uid: PlayerUid,
  identity: { name?: string; email?: string | null } = {},
): OperatorSessionVerdict => ({
  kind: 'operator',
  identity: {
    uid,
    name: identity.name ?? 'Test User',
    email: identity.email === undefined ? `${uid}@example.com` : identity.email,
    picture: null,
    signInProvider: 'google.com',
  },
})

/** Stub `/api/permissions/of/:uid` to answer `permissions` (or a failure). */
function servePermissions(answer: Permission[] | { status: number } | Error) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (answer instanceof Error) throw answer
    if ('status' in answer) return new Response('nope', { status: answer.status })
    return Response.json(answer)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const requestWith = (token: string, environment: StudioAuthEnv = env) =>
  createApp().request('/test', { headers: { Authorization: `Bearer ${token}` } }, environment)

async function requestAs(uid: PlayerUid) {
  mockVerify.mockResolvedValue(operatorVerdict(uid))
  return requestWith('session-token')
}

describe('studioAuthMiddleware', () => {
  let telemetrySink: TelemetrySinkHandle

  beforeEach(() => {
    vi.clearAllMocks()
    servePermissions([])
    telemetrySink = installTelemetrySink()
  })

  afterEach(() => {
    telemetrySink.uninstall()
    vi.useRealTimers()
  })

  it('answers 401 without an Authorization header', async () => {
    const result = await createApp().request('/test', {}, env)

    expect(result.status).toBe(401)
    expect(await result.json()).toEqual({ error: 'Authentication required' })
    expect(mockVerify).not.toHaveBeenCalled()
  })

  it('answers 401 for an Authorization header without the Bearer scheme', async () => {
    const result = await createApp().request(
      '/test',
      { headers: { Authorization: 'Basic abc123' } },
      env,
    )

    expect(result.status).toBe(401)
    expect(await result.json()).toEqual({ error: 'Authentication required' })
  })

  it('asks the API who the token names, as the studio', async () => {
    servePermissions(adminPermissions())
    mockVerify.mockResolvedValue(operatorVerdict(freshUid()))

    await requestWith('session-token', { ...env, API_BASE_URL: 'https://api.test' })

    expect(mockVerify).toHaveBeenCalledWith({
      apiBaseUrl: 'https://api.test',
      token: 'session-token',
      syncToken: 'sync-secret',
    })
  })

  it.each([StudioSessionRefusals.invalidSession, StudioSessionRefusals.guest])(
    'answers 401 when the API refuses the session (%s)',
    async (refusal) => {
      mockVerify.mockResolvedValue({ kind: 'refused', refusal })

      const result = await requestWith('stale-token')

      expect(result.status).toBe(401)
      expect(await result.json()).toEqual({ error: 'Invalid or expired token' })
      telemetrySink.expectTelemetry({
        channel: 'trace',
        scope: 'studioAccess',
        message: 'Operator token refused',
        fieldsContaining: { channel: 'http', refusal },
      })
    },
  )

  it('answers 503, not 401, when the API cannot verify the session', async () => {
    mockVerify.mockResolvedValue({ kind: 'unavailable' })

    const result = await requestWith('session-token')

    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ error: 'Studio temporarily unavailable' })
  })

  it('refuses a signed-in user with no studio role', async () => {
    servePermissions([])

    const result = await requestAs(freshUid())

    expect(result.status).toBe(403)
    expect(await result.json()).toEqual({ error: 'No studio role' })
    telemetrySink.expectTelemetry({
      channel: 'trace',
      scope: 'studioAccess',
      message: 'Studio access denied',
    })
  })

  it('refuses an alpha tester, who holds no creator role', async () => {
    servePermissions([{ ...creatorPermissions('sudoku')[0]!, role: 'alpha-tester' }])

    const result = await requestAs(freshUid())

    expect(result.status).toBe(403)
  })

  it('admits a creator of one game and attaches their context', async () => {
    const uid = freshUid()
    servePermissions(creatorPermissions('findTheDifferences'))

    const result = await requestAs(aPlayerUid(uid))

    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({
      uid,
      email: `${uid}@example.com`,
      displayName: 'Test User',
      permissions: creatorPermissions('findTheDifferences'),
      actor: { kind: 'person', uid, label: 'Test User', tokenId: null },
    })
  })

  it('admits an admin', async () => {
    servePermissions(adminPermissions())

    expect((await requestAs(freshUid())).status).toBe(200)
  })

  it('carries an operator without an email as an empty one', async () => {
    const uid = freshUid()
    servePermissions(adminPermissions())
    mockVerify.mockResolvedValue(operatorVerdict(aPlayerUid(uid), { name: '', email: null }))

    const result = await requestWith('session-token')

    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ uid, email: '', displayName: '' })
  })

  // The API verified the person; the studio asks for their permissions as itself, so the API's
  // per-IP limit (one Cloudflare egress address for every operator) never throttles them together.
  it('asks the API for a verified person permissions as the studio', async () => {
    const fetchMock = servePermissions(adminPermissions())
    const uid = freshUid()

    await requestAs(aPlayerUid(uid))

    expect(fetchMock).toHaveBeenCalledWith(`http://localhost:9787/api/permissions/of/${uid}`, {
      headers: { Authorization: 'Bearer sync-secret' },
    })
  })

  it('asks without a credential where the studio holds no sync token (development)', async () => {
    const fetchMock = servePermissions(adminPermissions())
    const uid = freshUid()
    mockVerify.mockResolvedValue(operatorVerdict(aPlayerUid(uid)))

    const result = await requestWith('session-token', developmentEnv)

    expect(result.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledWith(`http://localhost:9787/api/permissions/of/${uid}`, {
      headers: {},
    })
  })

  it.each([
    ['answers an error', { status: 500 }],
    ['is unreachable', new Error('connect ECONNREFUSED')],
  ])('answers 503, not 403, when the API %s and nothing is cached', async (_label, answer) => {
    servePermissions(answer)

    const result = await requestAs(freshUid())

    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ error: 'Studio temporarily unavailable' })
    expect(telemetrySink.entries).toContainEqual(
      objectContaining({ channel: 'degraded', scope: 'studioAuth' }),
    )
  })

  it('reuses cached permissions within the cache period', async () => {
    const uid = freshUid()
    const fetchMock = servePermissions(adminPermissions())
    await requestAs(aPlayerUid(uid))

    await requestAs(aPlayerUid(uid))

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('lands a revoke once the cache period has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const uid = freshUid()
    servePermissions(creatorPermissions('findTheDifferences'))
    expect((await requestAs(aPlayerUid(uid))).status).toBe(200)

    servePermissions([])
    vi.advanceTimersByTime(PERMISSIONS_CACHE_TTL_MS + 1)

    expect((await requestAs(aPlayerUid(uid))).status).toBe(403)
  })

  it('falls back to stale cached permissions when a later lookup fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const uid = freshUid()
    servePermissions(creatorPermissions('findTheDifferences'))
    await requestAs(aPlayerUid(uid))

    servePermissions({ status: 502 })
    vi.advanceTimersByTime(PERMISSIONS_CACHE_TTL_MS + 1)

    expect((await requestAs(aPlayerUid(uid))).status).toBe(200)
    telemetrySink.expectTelemetry({ channel: 'degraded', scope: 'studioAuth' })
  })
})

describe('studioAuthMiddleware dev bypass', () => {
  it('acts as the platform owner with admin permissions, asking the API nothing', async () => {
    const result = await createApp().request(
      '/test',
      {},
      { ...env, MODE: 'development', BYPASS_AUTH: 'true' },
    )

    const body = await result.json<{ uid: PlayerUid; permissions: Permission[] }>()
    expect(body.uid).toBe(PLATFORM_OWNER_UID)
    expect(Permission.isAdmin(body.permissions)).toBe(true)
    expect(mockVerify).not.toHaveBeenCalled()
  })

  it('is off outside development, whatever the flag says', async () => {
    mockVerify.mockResolvedValue({ kind: 'refused', refusal: StudioSessionRefusals.invalidSession })

    const result = await createApp().request(
      '/test',
      { headers: { Authorization: 'Bearer forged' } },
      { ...env, MODE: 'production', BYPASS_AUTH: 'true' },
    )

    expect(result.status).toBe(401)
  })
})
