// Rules: models-and-profiles.md ("Parameters"): a model's parameters with their original defaults and overrides kept
// apart in layers: the team's, each member's own (their agents set it too) and each connected app's own. A member's
// job takes their own over the team's over the original; an app's takes the app's instead of a member's. Every change
// is checked against the schema and audited.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentTokenStore } from '../../../../server/auth/agentTokens'
import { issueAppToken } from '../../../../server/auth/appTokens'
import { authSecret } from '../../../../server/auth/authServer'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { ModelParametersView } from '../../../../shared/types/modelParameters'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
} from '../../../../test/worker/studioWorker'

const MODEL = 'ace-music-v1-flash'
const PARAMETERS = `/api/v1/generation/models/${MODEL}/parameters`

type Auth = { cookie?: string; token?: string }

let worker: StudioWorker
let owner: Auth
let member: Auth
let agent: Auth
let app: Auth
let ownerId: string

const authOf = (auth: Auth) => ({
  ...(auth.cookie === undefined ? {} : { cookie: auth.cookie }),
  ...(auth.token === undefined ? {} : { headers: { authorization: `Bearer ${auth.token}` } }),
})

const put = (key: string, body: unknown, auth: Auth) =>
  worker.request(`${PARAMETERS}/${key}`, {
    method: 'PUT',
    ...authOf(auth),
    body: JSON.stringify(body),
  })

const view = async (auth: Auth, query = ''): Promise<ModelParametersView> =>
  (await worker.request(`${PARAMETERS}${query}`, authOf(auth))).json<ModelParametersView>()

const entryOf = async (key: string, auth: Auth = owner, query = '') =>
  (await view(auth, query)).parameters.find((entry) => entry.parameter.key === key)

const audits = () =>
  worker.env.STUDIO_DB.prepare(
    "SELECT actorKind, action, target, detail FROM studioAuditLog WHERE action = 'modelParameterDefaultChanged' ORDER BY id",
  ).all<{ actorKind: string; action: string; target: string; detail: string }>()

const lastAudit = async () =>
  JSON.parse((await audits()).results.at(-1)?.detail ?? '{}') as Record<string, unknown>

/** An approved connected app `minis` and a token it holds for the owner. */
const connectMinis = async (): Promise<string> => {
  await worker.env.STUDIO_DB.prepare(
    `INSERT INTO connectedApp (id, origin, manifest, status, approvedScopes, addedBy, addedAt, readAt)
     VALUES ('minis', 'https://studio-app.minis.gg', '{}', 'approved', '["jobs:run","jobs:read"]', ?, 0, 0)`,
  )
    .bind(ownerId)
    .run()
  const issued = await issueAppToken(
    { rootSecret: authSecret(worker.env), issuer: TEST_ORIGIN },
    { appId: 'minis', memberId: ownerId, scopes: ['jobs:run', 'jobs:read'] },
    new Date(),
  )
  return issued.token
}

beforeAll(async () => {
  worker = await startStudioWorker()
  owner = { cookie: await worker.signIn(OWNER_EMAIL) }
  const me = await worker.request('/api/v1/me', authOf(owner))
  ownerId = (await me.json<{ id: string }>()).id
  await worker.request('/api/v1/invites', {
    method: 'POST',
    ...authOf(owner),
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = { cookie: await worker.signIn('member@studio.test') }
  agent = {
    token: (
      await new AgentTokenStore(createStudioDatabase(worker.env.STUDIO_DB)).mint({
        uid: aPlayerUid(ownerId),
        label: 'tuning agent',
      })
    ).grant.accessToken,
  }
  app = { token: await connectMinis() }
})

afterAll(() => worker.dispose())

describe('a model’s parameters', () => {
  it('lists each with its original default, no override, and the current one', async () => {
    expect(await view(owner)).toMatchObject({ modelId: MODEL, own: 'mine' })
    expect(await entryOf('cfg_scale')).toMatchObject({
      original: 1,
      team: null,
      own: null,
      current: 1,
    })
    expect(await entryOf('sampler')).toMatchObject({ original: 'ab3', own: null, current: 'ab3' })
  })

  it('answers 404 for a model there is none of', async () => {
    const response = await worker.request(
      '/api/v1/generation/models/nope/parameters',
      authOf(owner),
    )
    expect(response.status).toBe(404)
  })

  it("keeps a member's override as their own, apart from the original, and audits it", async () => {
    const set = await put('cfg_scale', { value: 3, reason: 'livelier' }, owner)
    expect(set.status).toBe(200)
    expect(await entryOf('cfg_scale')).toMatchObject({
      original: 1,
      team: null,
      own: 3,
      current: 3,
    })
    expect(await entryOf('cfg_scale', member)).toMatchObject({ own: null, current: 1 })
    const { results } = await audits()
    expect(results.at(-1)).toMatchObject({ actorKind: 'person', target: `model:${MODEL}` })
    expect(await lastAudit()).toEqual({
      for: `member:${ownerId}`,
      key: 'cfg_scale',
      from: null,
      to: 3,
      original: 1,
      reason: 'livelier',
    })
  })

  it("keeps the team's override for everyone, under each member's own", async () => {
    const set = await put('cfg_scale', { value: 2, for: 'team', reason: 'house style' }, member)
    expect(set.status).toBe(200)
    expect(await entryOf('cfg_scale', member)).toMatchObject({ team: 2, own: null, current: 2 })
    expect(await entryOf('cfg_scale', owner)).toMatchObject({ team: 2, own: 3, current: 3 })
    expect(await lastAudit()).toMatchObject({ for: 'team', from: null, to: 2 })
  })

  it('lets an agent set and clear its member’s own override, audited as the agent', async () => {
    const set = await put('sampling.music.top_k', { value: 64, reason: 'tighter' }, agent)
    expect(set.status).toBe(200)
    expect(await entryOf('sampling.music.top_k')).toMatchObject({ original: 100, own: 64 })
    const cleared = await put('sampling.music.top_k', { value: null }, agent)
    expect(cleared.status).toBe(200)
    expect(await entryOf('sampling.music.top_k')).toMatchObject({ own: null, current: 100 })
    const { results } = await audits()
    expect(results.slice(-2).map((row) => row.actorKind)).toEqual(['agent', 'agent'])
    expect(await lastAudit()).toMatchObject({ for: `member:${ownerId}`, from: 64, to: null })
  })

  it("gives an app its own overrides instead of its member's, over the team's", async () => {
    expect(await view(app)).toMatchObject({ own: 'app:minis' })
    expect(await entryOf('cfg_scale', app)).toMatchObject({ team: 2, own: null, current: 2 })
    const set = await put('cfg_scale', { value: 4 }, app)
    expect(set.status).toBe(200)
    expect(await entryOf('cfg_scale', app)).toMatchObject({ team: 2, own: 4, current: 4 })
    expect(await entryOf('cfg_scale', owner)).toMatchObject({ own: 3, current: 3 })
    expect(await lastAudit()).toMatchObject({ for: 'app:minis', to: 4 })
  })

  it("lets a member read and set an app's overrides", async () => {
    expect(await entryOf('cfg_scale', member, '?for=app:minis')).toMatchObject({ own: 4 })
    const set = await put('redo', { value: 32, for: 'app:minis' }, member)
    expect(set.status).toBe(200)
    expect(await entryOf('redo', app)).toMatchObject({ own: 32, current: 32 })
    expect(await entryOf('redo', member)).toMatchObject({ own: null, current: 16 })
  })

  it.each([
    ["the team's", { for: 'team' }],
    ["another app's", { for: 'app:other' }],
  ])('refuses an app setting %s', async (_name, holder) => {
    const response = await put('cfg_scale', { value: 5, ...holder }, app)
    expect(response.status).toBe(403)
  })

  it("refuses an app reading another app's", async () => {
    const response = await worker.request(`${PARAMETERS}?for=app:other`, authOf(app))
    expect(response.status).toBe(403)
  })

  it('refuses an app there is none of', async () => {
    const set = await put('cfg_scale', { value: 5, for: 'app:nope' }, member)
    expect(set.status).toBe(400)
    expect((await set.json<{ error: string }>()).error).toContain('nope')
    const read = await worker.request(`${PARAMETERS}?for=app:nope`, authOf(member))
    expect(read.status).toBe(400)
  })

  it('leaves the other overrides as they are when one is cleared', async () => {
    await put('redo', { value: 32 }, owner)
    await put('redo', { value: null }, owner)
    expect(await entryOf('cfg_scale')).toMatchObject({ own: 3 })
  })

  it.each([
    ['a value outside its range', 'cfg_scale', { value: 0.5 }, 'from 1 to 20'],
    ['a value of the wrong kind', 'abc', { value: 'yes' }, 'on or off'],
    ['a key the model has no parameter for', 'concurrency', { value: 2 }, 'no parameter'],
    ['a body without a value', 'cfg_scale', {}, 'value'],
    ['a holder there is no word for', 'cfg_scale', { value: 2, for: 'everyone' }, 'for'],
  ])('refuses %s', async (_name, key, body, says) => {
    const response = await put(key, body, owner)
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toContain(says)
  })

  it('keeps both of two overrides set at once', async () => {
    const [plan, music] = await Promise.all([
      put('sampling.plan.top_k', { value: 40 }, owner),
      put('sampling.music.window', { value: 20 }, owner),
    ])
    expect([plan.status, music.status]).toEqual([200, 200])
    expect(await entryOf('sampling.plan.top_k')).toMatchObject({ own: 40 })
    expect(await entryOf('sampling.music.window')).toMatchObject({ own: 20 })
    await Promise.all([
      put('sampling.plan.top_k', { value: null }, owner),
      put('sampling.music.window', { value: null }, owner),
    ])
    expect(await entryOf('sampling.plan.top_k')).toMatchObject({ own: null })
    expect(await entryOf('sampling.music.window')).toMatchObject({ own: null })
  })

  it('records nothing when the override does not change', async () => {
    const before = (await audits()).results.length
    const again = await put('cfg_scale', { value: 3 }, owner)
    expect(await again.json()).toMatchObject({ changed: false })
    expect((await audits()).results.length).toBe(before)
  })
})
