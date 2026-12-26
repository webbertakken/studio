// Rules: connected-apps.md (Manifest, Registration); public-api.md (Shape).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { database } from '../../../server/db/database'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { rereadEveryApp } from './apps'
import { SIGNATURE_TOLERANCE_MS, signatureOf } from './appSignature'
import { MANIFEST_PATH } from './manifest'

const ORIGIN = 'https://studio-app.minis.gg'

const manifest = (overrides: Record<string, unknown> = {}) => ({
  manifestVersion: 1,
  id: 'minis',
  name: 'Minis',
  origin: ORIGIN,
  icon: `${ORIGIN}/icon.svg`,
  entries: [{ id: 'ftd', label: 'Find the Differences', path: '/ftd' }],
  scopes: ['jobs:run', 'assets:read'],
  destinations: [{ id: 'games', label: 'Games', kinds: ['image'], endpoint: `${ORIGIN}/in` }],
  ...overrides,
})

let served: unknown = manifest()
let studio: StudioWorker
let owner: string
let member: string

const realFetch = globalThis.fetch

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === `${ORIGIN}${MANIFEST_PATH}`) return Response.json(served)
    if (url.endsWith(MANIFEST_PATH)) return new Response('gone', { status: 404 })
    return realFetch(input, init)
  })
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  await studio.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = await studio.signIn('member@studio.test')
})

afterEach(() => {
  served = manifest()
})

afterAll(async () => {
  await studio.dispose()
  vi.unstubAllGlobals()
})

const call = (method: string, path: string, cookie: string, body?: unknown) =>
  studio.request(`/api/v1${path}`, {
    method,
    cookie,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

/** The owner offers the member the app, and the member installs it (connected-apps.md, App store). */
const offerToMember = async () => {
  const { id } = await (await call('GET', '/me', member)).json<{ id: string }>()
  await call('PUT', `/apps/minis/members/${id}`, owner)
  await call('POST', '/apps/minis/install', member)
}

const listedIds = async (cookie: string) =>
  (await (await call('GET', '/apps', cookie)).json<{ items: { id: string }[] }>()).items.map(
    (app) => app.id,
  )

describe('connected apps', () => {
  it('lets only the owner add an app', async () => {
    expect((await call('POST', '/apps', member, { origin: ORIGIN })).status).toBe(403)
  })

  it('refuses an origin that is not https', async () => {
    const response = await call('POST', '/apps', owner, { origin: 'http://studio-app.minis.gg' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'bad_origin' })
  })

  it('refuses an invalid manifest, naming every error, and keeps nothing', async () => {
    served = manifest({ id: 'Bad Id', entries: [] })
    const response = await call('POST', '/apps', owner, { origin: ORIGIN })
    expect(response.status).toBe(422)
    const body = await response.json<{ code: string; error: string }>()
    expect(body.code).toBe('invalid_manifest')
    expect(body.error).toContain('id:')
    expect(body.error).toContain('entries:')
    expect(await listedIds(owner)).toEqual([])
  })

  it('adds an app waiting for approval, hidden from members until approved and offered', async () => {
    const added = await call('POST', '/apps', owner, { origin: `${ORIGIN}/` })
    expect(added.status).toBe(201)
    expect(await added.json()).toMatchObject({
      id: 'minis',
      status: 'pending',
      approvedScopes: [],
      pendingScopes: ['jobs:run', 'assets:read'],
    })
    expect(await listedIds(owner)).toEqual(['minis'])
    expect(await listedIds(member)).toEqual([])
    expect((await call('POST', '/apps', owner, { origin: ORIGIN })).status).toBe(409)

    const approved = await call('POST', '/apps/minis/approve', owner)
    const { app, secret } = await approved.json<{
      app: { status: string; approvedScopes: string[] }
      secret: string
    }>()
    expect(app).toMatchObject({ status: 'approved', approvedScopes: ['jobs:run', 'assets:read'] })
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    expect(await listedIds(member)).toEqual([])
    await offerToMember()
    expect(await listedIds(member)).toEqual(['minis'])
    const listed = await (await call('GET', '/apps', owner)).text()
    expect(listed).not.toContain(secret)
  })

  it('keeps new scopes pending after a re-read until the owner approves them', async () => {
    served = manifest({ scopes: ['jobs:run', 'assets:read', 'review:write'] })
    const reread = await call('POST', '/apps/minis/reread', owner)
    expect(await reread.json()).toMatchObject({
      status: 'approved',
      approvedScopes: ['jobs:run', 'assets:read'],
      pendingScopes: ['review:write'],
      readErrors: null,
    })
  })

  it('approves new scopes without rotating the signing secret', async () => {
    served = manifest({ scopes: ['jobs:run', 'assets:read', 'review:write'] })
    await call('POST', '/apps/minis/reread', owner)
    const approved = await call('POST', '/apps/minis/approve', owner)
    expect(await approved.json()).toMatchObject({
      app: { approvedScopes: ['jobs:run', 'assets:read', 'review:write'], pendingScopes: [] },
      secret: null,
    })
  })

  it('replaces a lost signing secret, shown once, for the owner only', async () => {
    expect((await call('POST', '/apps/minis/secret', member)).status).toBe(403)
    const rotated = await call('POST', '/apps/minis/secret', owner)
    expect((await rotated.json<{ secret: string }>()).secret).toMatch(/^[0-9a-f]{64}$/)
    expect((await call('POST', '/apps/nobody/secret', owner)).status).toBe(404)
  })

  it('re-reads every app once a day, counting the reads that failed', async () => {
    served = manifest({ entries: [] })
    const db = database(studio.env.STUDIO_DB)
    expect(await rereadEveryApp(db, fetch, new Date())).toEqual({ read: 1, failed: 1 })
    served = manifest()
    expect(await rereadEveryApp(db, fetch, new Date())).toEqual({ read: 1, failed: 0 })
  })

  it('keeps the last good manifest when a re-read fails, and says why', async () => {
    served = manifest({ entries: [] })
    const reread = await call('POST', '/apps/minis/reread', owner)
    const view = await reread.json<{ entries: unknown[]; readErrors: string[] }>()
    expect(view.entries).toHaveLength(1)
    expect(view.readErrors.join()).toContain('entries')
  })

  it('hides a disabled app from members and removes an app for good', async () => {
    await call('PATCH', '/apps/minis', owner, { enabled: false })
    expect(await listedIds(member)).toEqual([])
    await call('PATCH', '/apps/minis', owner, { enabled: true })
    expect(await listedIds(member)).toEqual(['minis'])
    expect((await call('DELETE', '/apps/minis', owner)).status).toBe(204)
    expect(await listedIds(owner)).toEqual([])
    expect((await call('DELETE', '/apps/minis', owner)).status).toBe(404)
  })
})

describe('the session handoff', () => {
  const approve = async () => {
    served = manifest()
    await call('POST', '/apps', owner, { origin: ORIGIN })
    await call('POST', '/apps/minis/approve', owner)
    await offerToMember()
  }

  const tokenFor = async (cookie: string) =>
    (await call('POST', '/apps/minis/token', cookie)).json<{
      token: string
      scopes: string[]
      member: { id: string; role: string }
    }>()

  const asApp = (token: string, path: string) =>
    studio.request(`/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })

  it('hands a member a token the app acts with, holding only its approved scopes', async () => {
    await approve()
    const handed = await tokenFor(member)
    expect(handed.scopes).toEqual(['jobs:run', 'assets:read'])
    expect(handed.member.role).toBe('member')
    const me = await asApp(handed.token, '/me')
    expect(me.status).toBe(200)
    // The app learns whom the token names from the studio, never from the member.
    expect(await me.json()).toMatchObject({ id: handed.member.id, email: 'member@studio.test' })
    expect((await asApp(handed.token, '/members')).status).toBe(403)
  })

  it('never hands an app the owner role or team scopes, even for the owner', async () => {
    const handed = await tokenFor(owner)
    expect(handed.scopes).not.toContain('team:write')
    const added = await studio.request('/api/v1/apps', {
      method: 'POST',
      headers: { authorization: `Bearer ${handed.token}` },
      body: JSON.stringify({ origin: ORIGIN }),
    })
    expect(added.status).toBe(403)
  })

  it('refuses to hand a token out for an app that is not approved', async () => {
    expect((await call('POST', '/apps/nobody/token', member)).status).toBe(404)
  })

  it('stops a handed token the moment its app is disabled', async () => {
    const { token } = await tokenFor(member)
    await call('PATCH', '/apps/minis', owner, { enabled: false })
    expect((await asApp(token, '/me')).status).toBe(401)
    await call('PATCH', '/apps/minis', owner, { enabled: true })
    expect((await asApp(token, '/me')).status).toBe(200)
  })

  it('refuses an app token handing on another app token', async () => {
    const { token } = await tokenFor(member)
    const response = await studio.request('/api/v1/apps/minis/token', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(response.status).toBe(403)
  })

  const serverToken = async (body: string, signature: string) =>
    studio.request('/api/v1/apps/minis/server-token', {
      method: 'POST',
      headers: { 'studio-signature': signature },
      body,
    })

  const freshSecret = async () =>
    (await (await call('POST', '/apps/minis/secret', owner)).json<{ secret: string }>()).secret

  it("hands an app's own backend a token for the owner's work, as a member", async () => {
    await approve()
    const secret = await freshSecret()
    const response = await serverToken('{}', await signatureOf(secret, '{}', new Date()))
    expect(response.status).toBe(200)
    const handed = await response.json<{
      token: string
      scopes: string[]
      member: { id: string; role: string }
    }>()
    expect(handed.scopes).toEqual(['jobs:run', 'assets:read'])
    expect(handed.member.role).toBe('member')
    expect((await asApp(handed.token, '/me')).status).toBe(200)
    expect((await asApp(handed.token, '/members')).status).toBe(403)
  })

  it('refuses a server token for a wrong, stale or missing signature', async () => {
    const secret = await freshSecret()
    const stale = new Date(Date.now() - SIGNATURE_TOLERANCE_MS - 60_000)
    const refusals = [
      await serverToken('{}', await signatureOf('not-the-secret', '{}', new Date())),
      await serverToken('{}', await signatureOf(secret, '{}', stale)),
      await serverToken('{"more":1}', await signatureOf(secret, '{}', new Date())),
      await serverToken('{}', ''),
    ]
    for (const refused of refusals) {
      expect(refused.status).toBe(401)
      expect((await refused.json<{ code: string }>()).code).toBe('app_signature_invalid')
    }
  })

  it('refuses a server token to a disabled app', async () => {
    const secret = await freshSecret()
    await call('PATCH', '/apps/minis', owner, { enabled: false })
    const refused = await serverToken('{}', await signatureOf(secret, '{}', new Date()))
    await call('PATCH', '/apps/minis', owner, { enabled: true })
    expect(refused.status).toBe(401)
  })

  it('publishes the key apps verify with', async () => {
    const response = await studio.request('/.well-known/jwks.json')
    expect(response.status).toBe(200)
    const { keys } = await response.json<{ keys: { kid: string; crv: string }[] }>()
    expect(keys[0]?.crv).toBe('Ed25519')
  })
})
