// Rules: public-api.md (Models); scope.md (Models: model roles with a default per role).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const ROLES = '/api/v1/generation/model-roles'

let worker: StudioWorker
let ownerCookie: string
let memberCookie: string

const put = (path: string, cookie: string, body: unknown) =>
  worker.request(`${ROLES}${path}`, { method: 'PUT', cookie, body: JSON.stringify(body) })

beforeAll(async () => {
  worker = await startStudioWorker()
  ownerCookie = await worker.signIn(OWNER_EMAIL)
  await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: ownerCookie,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  memberCookie = await worker.signIn('member@studio.test')
})

afterAll(async () => {
  await worker.dispose()
})

describe('model roles', () => {
  it('admits the invited member', async () => {
    const me = await worker.request('/api/v1/me', { cookie: memberCookie })
    expect(await me.json()).toMatchObject({ role: 'member' })
  })

  it('lets the owner set a global default the studio runs in the role, and audits it', async () => {
    const set = await put('/defaults/generate', ownerCookie, {
      modelId: 'z-image-turbo',
      reason: 'faster',
    })
    expect(set.status).toBe(200)
    expect(await set.json()).toEqual({
      role: 'generate',
      modelId: 'z-image-turbo',
      changed: true,
    })
    const view = await worker.request(ROLES, { cookie: ownerCookie })
    const { records } = await view.json<{ records: Record<string, { modelId: string } | null> }>()
    expect(records['generate']?.modelId).toBe('z-image-turbo')
    expect(Object.keys(records['generate'] ?? {}).toSorted()).toEqual(['by', 'modelId', 'since'])
    const history = await worker.request(`${ROLES}/history?role=generate`, { cookie: ownerCookie })
    const { entries } = await history.json<{ entries: { action: string }[] }>()
    expect(entries.map((entry) => entry.action)).toContain('modelRoleDefaultChanged')
  })

  it('refuses a member a global default', async () => {
    const set = await put('/defaults/generate', memberCookie, { modelId: 'qwen-image-2512' })
    expect(set.status).toBe(403)
  })

  it('refuses a model without a route (404) and one without the role mode (400)', async () => {
    expect(
      (await put('/defaults/generate', ownerCookie, { modelId: 'no-such-model' })).status,
    ).toBe(404)
    expect((await put('/defaults/generate', ownerCookie, { modelId: 'lama' })).status).toBe(400)
  })

  it('lets a member override a project and resolves the override before the default', async () => {
    const set = await put('/projects/minis-ftd/remove', memberCookie, { modelId: 'flux-erase' })
    expect(set.status).toBe(200)
    const view = await set.json<{
      projectId: string
      roles: Record<string, { override: string | null; resolved: unknown; plan: unknown }>
    }>()
    expect(view.projectId).toBe('minis-ftd')
    expect(view.roles['remove']?.override).toBe('flux-erase')
    expect(view.roles['remove']?.resolved).toEqual({ modelId: 'flux-erase', source: 'override' })
    expect(view.roles['remove']?.plan).toMatchObject({ ok: true, modelId: 'flux-erase' })
    const cleared = await put('/projects/minis-ftd/remove', memberCookie, { modelId: null })
    const after = await cleared.json<{ roles: Record<string, { override: string | null }> }>()
    expect(after.roles['remove']?.override).toBeNull()
  })

  it('plans each role of a project before it runs, or says why it cannot', async () => {
    const read = await worker.request(`${ROLES}/projects/minis-plans`, { cookie: memberCookie })
    const view = await read.json<{ roles: Record<string, { plan: { ok: boolean } }> }>()
    expect(view.roles['generate']?.plan).toMatchObject({ ok: true, modelId: 'z-image-turbo' })
    for (const role of ['remove', 'change', 'generate'])
      expect(view.roles[role]?.plan).toHaveProperty('ok')
  })

  it('refuses a malformed project id and an unknown role', async () => {
    expect(
      (await worker.request(`${ROLES}/projects/bad%20id`, { cookie: memberCookie })).status,
    ).toBe(400)
    expect((await put('/projects/minis-ftd/paint', memberCookie, { modelId: null })).status).toBe(
      400,
    )
  })
})
