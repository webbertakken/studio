import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { StudioAuthContext, StudioAuthEnv } from '../../shared/auth/types'
import { studioModule } from './studioModule'

type TestApp = {
  Bindings: StudioAuthEnv
  Variables: StudioAuthContext['Variables'] & { greeting: string }
}

const signedOut: StudioAuthEnv = { STUDIO_DB: {} as D1Database }
const bypassed: StudioAuthEnv = { ...signedOut, MODE: 'development', BYPASS_AUTH: 'true' }

const publicGroup = new Hono<TestApp>().get('/public/hello', (c) =>
  c.json({ said: c.get('greeting') }),
)
const adminsOnlyGroup = new Hono<TestApp>()
  .use('/*', async (c) => c.json({ error: 'admins only' }, 403))
  .get('/review', (c) => c.json({ reviewed: true }))

const testModule = studioModule<TestApp>({
  mount: '/test',
  provide: async (c, next) => {
    c.set('greeting', 'hello')
    await next()
  },
  publicRoutes: (api) => api.route('/', publicGroup),
  routes: (api) => api.route('/', adminsOnlyGroup),
})

const request = (path: string, env: StudioAuthEnv, init: RequestInit = {}) =>
  testModule.request(path, init, env)

describe('studioModule', () => {
  it('answers an open health check under <mount>/api', async () => {
    const response = await request('/test/api/health', signedOut)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('serves public groups before the auth, with the provided services', async () => {
    const response = await request('/test/api/public/hello', signedOut)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ said: 'hello' })
  })

  it('refuses the authoring groups and the probe without a session', async () => {
    expect((await request('/test/api/review', signedOut)).status).toBe(401)
    expect((await request('/test/api/auth/check', signedOut)).status).toBe(401)
  })

  it("answers the AuthGate's probe before a group's own guard", async () => {
    const probe = await request('/test/api/auth/check', bypassed)

    expect(probe.status).toBe(200)
    expect(await probe.json()).toMatchObject({ ok: true })
    expect((await request('/test/api/review', bypassed)).status).toBe(403)
  })

  it('answers CORS through the studio allowlist', async () => {
    const allowed = await request('/test/api/health', signedOut, {
      headers: { Origin: 'https://studio.minis.gg' },
    })
    const foreign = await request('/test/api/health', signedOut, {
      headers: { Origin: 'https://evil.example' },
    })

    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://studio.minis.gg')
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBe('https://minis.gg')
  })

  it('answers nothing outside its mount', async () => {
    expect((await request('/other/api/health', signedOut)).status).toBe(404)
  })
})
