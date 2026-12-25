// The one shape of a module's API (architecture.md, Modules; public-api.md, Shape).
import type { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aPlayerUid } from '../../shared/kernel/testing'
import type { Scope } from '../../shared/scopes'
import { resolveStudioAccess, type StudioAccess } from '../auth/studioAccess'
import type { StudioAuthContext, StudioAuthEnv } from '../auth/types'
import { ApiRefusal, answerRefusal } from '../errors'
import { studioModule } from './studioModule'

vi.mock('../auth/studioAccess', () => ({ resolveStudioAccess: vi.fn() }))

const mockAccess = vi.mocked(resolveStudioAccess)

type TestApp = {
  Bindings: StudioAuthEnv
  Variables: StudioAuthContext['Variables'] & { greeting: string }
}

const env = {} as StudioAuthEnv

const MEMBER: StudioAccess = {
  ok: true,
  uid: aPlayerUid('ana'),
  email: 'ana@studio.test',
  displayName: 'Ana',
  role: 'member',
  actor: { kind: 'person', uid: aPlayerUid('ana'), label: 'Ana', tokenId: null },
}

const appOf = (scopes: ReadonlyArray<Scope>): StudioAccess => ({
  ...MEMBER,
  actor: { kind: 'agent', uid: aPlayerUid('ana'), label: 'app minis', tokenId: 'app:minis' },
  app: { id: 'minis', scopes },
})

const SIGNED_OUT: StudioAccess = {
  ok: false,
  status: 401,
  error: 'Sign in first',
  code: 'signed_out',
}

const testModule = studioModule<TestApp>({
  name: 'test',
  provide: async (c, next) => {
    c.set('greeting', 'hello')
    await next()
  },
  publicRoutes: (api) => api.get('/public/hello', (c) => c.json({ said: c.get('greeting') })),
  wireRoutes: (wire) => wire.get('/workers/hello', (c) => c.json({ said: c.get('greeting') })),
  appRoutes: {
    scopes: { read: 'jobs:read', write: 'jobs:run' },
    routes: (api) => api.get('/shared', (c) => c.json({ shared: true })),
  },
  routes: (api) =>
    api
      .use('/owners/*', async (c) => c.json({ error: 'owners only' }, 403))
      .get('/owners/review', (c) => c.json({ reviewed: true }))
      .get('/mine', (c) => c.json({ uid: c.get('uid'), role: c.get('role') })),
})

/** As the studio answers a refusal thrown in a module. */
const studioOf = (module: Hono<TestApp>) =>
  module.onError((error, c) => {
    if (error instanceof ApiRefusal) return answerRefusal(c, error)
    throw error
  })

const studio = studioOf(testModule)

const request = (path: string, init: RequestInit = {}) => studio.request(path, init, env)

describe('studioModule', () => {
  afterEach(() => vi.clearAllMocks())

  it('answers an open health check under /api/v1/<name>', async () => {
    const response = await request('/api/v1/test/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(mockAccess).not.toHaveBeenCalled()
  })

  it('serves public groups before the auth, with the provided services', async () => {
    const response = await request('/api/v1/test/public/hello')

    expect(await response.json()).toEqual({ said: 'hello' })
    expect(mockAccess).not.toHaveBeenCalled()
  })

  it('serves wire groups on the frozen worker path, outside the auth', async () => {
    const response = await request('/graphics/api/workers/hello')

    expect(await response.json()).toEqual({ said: 'hello' })
    expect(mockAccess).not.toHaveBeenCalled()
  })

  it('refuses the guarded groups and the probe without a session', async () => {
    mockAccess.mockResolvedValue(SIGNED_OUT)

    const mine = await request('/api/v1/test/mine')

    expect(mine.status).toBe(401)
    expect(await mine.json()).toEqual({ error: 'Sign in first', code: 'signed_out' })
    expect((await request('/api/v1/test/auth/check')).status).toBe(401)
  })

  it("puts the member's uid and role on the context", async () => {
    mockAccess.mockResolvedValue(MEMBER)

    expect(await (await request('/api/v1/test/mine')).json()).toEqual({
      uid: 'ana',
      role: 'member',
    })
  })

  it("answers the probe before a group's own guard", async () => {
    mockAccess.mockResolvedValue(MEMBER)

    expect((await request('/api/v1/test/auth/check')).status).toBe(200)
    expect((await request('/api/v1/test/owners/review')).status).toBe(403)
  })

  it('answers a connected app where it is open to apps, within its scopes', async () => {
    mockAccess.mockResolvedValue(appOf(['jobs:read']))
    expect((await request('/api/v1/test/shared')).status).toBe(200)

    mockAccess.mockResolvedValue(appOf(['jobs:run']))
    const read = await request('/api/v1/test/shared')
    expect(read.status).toBe(403)
    expect(await read.json()).toMatchObject({ code: 'scope_missing', scope: 'jobs:read' })
  })

  it('refuses a connected app everywhere else, whatever its scopes', async () => {
    mockAccess.mockResolvedValue(appOf(['jobs:read', 'jobs:run']))

    const mine = await request('/api/v1/test/mine')
    expect(mine.status).toBe(403)
    expect(await mine.json()).toMatchObject({ code: 'members_only' })
  })

  it('is closed to connected apps when it does not say that it is open', async () => {
    mockAccess.mockResolvedValue(appOf(['jobs:read', 'jobs:run']))
    const quiet = studioOf(
      studioModule<TestApp>({
        name: 'quiet',
        provide: async (_, next) => next(),
        routes: (api) => api.get('/mine', (c) => c.json({ uid: c.get('uid') })),
      }),
    )

    const mine = await quiet.request('/api/v1/quiet/mine', {}, env)
    expect(mine.status).toBe(403)
    expect(await mine.json()).toMatchObject({ code: 'members_only' })
  })

  it('answers nothing outside its paths', async () => {
    expect((await request('/test/api/health')).status).toBe(404)
    expect((await request('/graphics/api/health')).status).toBe(404)
  })
})
