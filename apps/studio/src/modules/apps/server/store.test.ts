// Rules: connected-apps.md (App store): the owner allows people an approved app; each person installs it themselves;
// the navigation lists only installed apps; an app's handed tokens work only for people who installed it.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { database } from '../../../server/db/database'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { signatureOf } from './appSignature'
import { MANIFEST_PATH } from './manifest'
import { connectedApp } from './schema'

const ORIGIN = 'https://studio-app.minis.gg'

const manifest = {
  manifestVersion: 1,
  id: 'minis',
  name: 'Minis',
  origin: ORIGIN,
  icon: `${ORIGIN}/icon.svg`,
  entries: [{ id: 'ftd', label: 'Find the Differences', path: '/ftd' }],
  scopes: ['jobs:run', 'assets:read'],
  destinations: [],
}

let studio: StudioWorker
let owner: string
let member: string
let memberId: string
let secret: string

const realFetch = globalThis.fetch

const call = (method: string, path: string, cookie: string, body?: unknown) =>
  studio.request(`/api/v1${path}`, {
    method,
    cookie,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

type Listed = { id: string; installed: boolean; allowedMembers: string[] | null }

const listed = async (cookie: string): Promise<Listed[]> =>
  (await (await call('GET', '/apps', cookie)).json<{ items: Listed[] }>()).items

const asApp = (token: string, path: string) =>
  studio.request(`/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === `${ORIGIN}${MANIFEST_PATH}`) return Response.json(manifest)
    return realFetch(input, init)
  })
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  await call('POST', '/invites', owner, { email: 'member@studio.test', role: 'member' })
  member = await studio.signIn('member@studio.test')
  memberId = (await (await call('GET', '/me', member)).json<{ id: string }>()).id
  await call('POST', '/apps', owner, { origin: ORIGIN })
  secret = (await (await call('POST', '/apps/minis/approve', owner)).json<{ secret: string }>())
    .secret
})

afterAll(async () => {
  await studio.dispose()
  vi.unstubAllGlobals()
})

describe('the app store', () => {
  it('offers an approved app to nobody but the owner until the owner allows them', async () => {
    expect(await listed(member)).toEqual([])
    expect(await listed(owner)).toMatchObject([
      { id: 'minis', installed: false, allowedMembers: [] },
    ])
  })

  it('refuses an install by someone the owner has not allowed', async () => {
    const refused = await call('POST', '/apps/minis/install', member)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: 'app_not_allowed' })
  })

  it('lets only the owner allow people', async () => {
    expect((await call('PUT', `/apps/minis/members/${memberId}`, member)).status).toBe(403)
    expect((await call('PUT', '/apps/minis/members/nobody', owner)).status).toBe(404)
    expect((await call('PUT', `/apps/nobody/members/${memberId}`, owner)).status).toBe(404)
  })

  it('offers an allowed person the app, not yet installed', async () => {
    expect((await call('PUT', `/apps/minis/members/${memberId}`, owner)).status).toBe(200)
    expect(await listed(member)).toMatchObject([
      { id: 'minis', installed: false, allowedMembers: null },
    ])
    expect(await listed(owner)).toMatchObject([{ id: 'minis', allowedMembers: [memberId] }])
  })

  it('hands no token for an app its person has not installed', async () => {
    const refused = await call('POST', '/apps/minis/token', member)
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: 'app_not_installed' })
  })

  it('installs the app for its person only, and hands them tokens', async () => {
    expect((await call('POST', '/apps/minis/install', member)).status).toBe(200)
    expect(await listed(member)).toMatchObject([{ id: 'minis', installed: true }])
    expect(await listed(owner)).toMatchObject([{ id: 'minis', installed: false }])
    const handed = await call('POST', '/apps/minis/token', member)
    expect(handed.status).toBe(200)
  })

  it("stops a person's tokens when they remove the app, and when the owner withdraws them", async () => {
    const { token } = await (
      await call('POST', '/apps/minis/token', member)
    ).json<{ token: string }>()
    expect((await asApp(token, '/me')).status).toBe(200)
    expect((await call('DELETE', '/apps/minis/install', member)).status).toBe(200)
    expect(await listed(member)).toMatchObject([{ id: 'minis', installed: false }])
    expect((await asApp(token, '/me')).status).toBe(401)

    await call('POST', '/apps/minis/install', member)
    expect((await asApp(token, '/me')).status).toBe(200)
    expect((await call('DELETE', `/apps/minis/members/${memberId}`, owner)).status).toBe(200)
    expect(await listed(member)).toEqual([])
    expect((await asApp(token, '/me')).status).toBe(401)
    await call('PUT', `/apps/minis/members/${memberId}`, owner)
    expect(await listed(member)).toMatchObject([{ id: 'minis', installed: false }])
  })

  it('lets the owner install an approved app without an allowance', async () => {
    expect((await call('POST', '/apps/minis/install', owner)).status).toBe(200)
    expect(await listed(owner)).toMatchObject([{ id: 'minis', installed: true }])
  })

  it('installs no app that is not approved', async () => {
    await call('PATCH', '/apps/minis', owner, { enabled: false })
    const refused = await call('POST', '/apps/minis/install', member)
    await call('PATCH', '/apps/minis', owner, { enabled: true })
    expect(refused.status).toBe(404)
  })

  it('takes installs from a person in the studio only, never an agent or an app', async () => {
    const { token } = await (
      await call('POST', '/apps/minis/token', owner)
    ).json<{ token: string }>()
    const byApp = await studio.request('/api/v1/apps/minis/install', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(byApp.status).toBe(403)
  })

  it("hands the app's own backend a token for the owner's work, installed or not", async () => {
    await call('DELETE', '/apps/minis/install', owner)
    const response = await studio.request('/api/v1/apps/minis/server-token', {
      method: 'POST',
      headers: { 'studio-signature': await signatureOf(secret, '{}', new Date()) },
      body: '{}',
    })
    const { token } = await response.json<{ token: string }>()
    expect((await asApp(token, '/me')).status).toBe(200)
  })

  it("removes an app's allowances and installs with the app", async () => {
    await call('POST', '/apps/minis/install', member)
    expect((await call('DELETE', '/apps/minis', owner)).status).toBe(204)
    const rows = await studio.env.STUDIO_DB.prepare('SELECT * FROM appMember').all()
    expect(rows.results).toEqual([])
    expect(await database(studio.env.STUDIO_DB).select().from(connectedApp).all()).toEqual([])
  })
})
