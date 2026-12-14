// Rules: models-and-profiles.md ("Parameters"): a model's parameters with their original defaults, overrides kept
// apart, set and cleared by a member or their agent, checked against the schema, audited.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentTokenStore } from '../../../../server/auth/agentTokens'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { ModelParametersView } from '../../../../shared/types/modelParameters'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const MODEL = 'ace-music-v1-flash'
const PARAMETERS = `/api/v1/generation/models/${MODEL}/parameters`

let worker: StudioWorker
let ownerCookie: string
let agentToken: string

const put = (key: string, body: unknown, auth: { cookie?: string; token?: string }) =>
  worker.request(`${PARAMETERS}/${key}`, {
    method: 'PUT',
    ...(auth.cookie === undefined ? {} : { cookie: auth.cookie }),
    ...(auth.token === undefined ? {} : { headers: { authorization: `Bearer ${auth.token}` } }),
    body: JSON.stringify(body),
  })

const view = async (): Promise<ModelParametersView> =>
  (await worker.request(PARAMETERS, { cookie: ownerCookie })).json<ModelParametersView>()

const entryOf = async (key: string) =>
  (await view()).parameters.find((entry) => entry.parameter.key === key)

const audits = () =>
  worker.env.STUDIO_DB.prepare(
    "SELECT actorKind, action, target, detail FROM studioAuditLog WHERE action = 'modelParameterDefaultChanged' ORDER BY id",
  ).all<{ actorKind: string; action: string; target: string; detail: string }>()

beforeAll(async () => {
  worker = await startStudioWorker()
  ownerCookie = await worker.signIn(OWNER_EMAIL)
  const me = await worker.request('/api/v1/me', { cookie: ownerCookie })
  const ownerId = (await me.json<{ id: string }>()).id
  agentToken = (
    await new AgentTokenStore(createStudioDatabase(worker.env.STUDIO_DB)).mint({
      uid: aPlayerUid(ownerId),
      label: 'tuning agent',
    })
  ).grant.accessToken
})

afterAll(() => worker.dispose())

describe('a model’s parameters', () => {
  it('lists each with its original default, no override, and the current one', async () => {
    expect(await entryOf('cfg_scale')).toMatchObject({ original: 1, override: null, current: 1 })
    expect(await entryOf('sampler')).toMatchObject({
      original: 'ab3',
      override: null,
      current: 'ab3',
    })
  })

  it('answers 404 for a model there is none of', async () => {
    const response = await worker.request('/api/v1/generation/models/nope/parameters', {
      cookie: ownerCookie,
    })
    expect(response.status).toBe(404)
  })

  it('keeps an override apart from the original default, and audits it', async () => {
    const set = await put('cfg_scale', { value: 3, reason: 'livelier' }, { cookie: ownerCookie })
    expect(set.status).toBe(200)
    expect(await entryOf('cfg_scale')).toMatchObject({ original: 1, override: 3, current: 3 })
    const { results } = await audits()
    expect(results.at(-1)).toMatchObject({
      actorKind: 'person',
      target: `model:${MODEL}`,
    })
    expect(JSON.parse(results.at(-1)?.detail ?? '{}')).toEqual({
      key: 'cfg_scale',
      from: null,
      to: 3,
      original: 1,
      reason: 'livelier',
    })
  })

  it('lets an agent set and clear an override for its member, audited as the agent', async () => {
    const set = await put(
      'sampling.music.top_k',
      { value: 64, reason: 'tighter' },
      { token: agentToken },
    )
    expect(set.status).toBe(200)
    expect(await entryOf('sampling.music.top_k')).toMatchObject({ original: 100, override: 64 })
    const cleared = await put('sampling.music.top_k', { value: null }, { token: agentToken })
    expect(cleared.status).toBe(200)
    expect(await entryOf('sampling.music.top_k')).toMatchObject({
      original: 100,
      override: null,
      current: 100,
    })
    const { results } = await audits()
    expect(results.slice(-2).map((row) => row.actorKind)).toEqual(['agent', 'agent'])
    expect(JSON.parse(results.at(-1)?.detail ?? '{}')).toMatchObject({ from: 64, to: null })
  })

  it('leaves the other overrides as they are when one is cleared', async () => {
    await put('redo', { value: 32 }, { cookie: ownerCookie })
    await put('redo', { value: null }, { cookie: ownerCookie })
    expect(await entryOf('cfg_scale')).toMatchObject({ override: 3 })
  })

  it.each([
    ['a value outside its range', 'cfg_scale', { value: 0.5 }, 'from 1 to 20'],
    ['a value of the wrong kind', 'abc', { value: 'yes' }, 'on or off'],
    ['a key the model has no parameter for', 'concurrency', { value: 2 }, 'no parameter'],
    ['a body without a value', 'cfg_scale', {}, 'value'],
  ])('refuses %s', async (_name, key, body, says) => {
    const response = await put(key, body, { cookie: ownerCookie })
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toContain(says)
  })

  it('keeps both of two overrides set at once', async () => {
    const [plan, music] = await Promise.all([
      put('sampling.plan.top_k', { value: 40 }, { cookie: ownerCookie }),
      put('sampling.music.window', { value: 20 }, { cookie: ownerCookie }),
    ])
    expect([plan.status, music.status]).toEqual([200, 200])
    expect(await entryOf('sampling.plan.top_k')).toMatchObject({ override: 40 })
    expect(await entryOf('sampling.music.window')).toMatchObject({ override: 20 })
    await Promise.all([
      put('sampling.plan.top_k', { value: null }, { cookie: ownerCookie }),
      put('sampling.music.window', { value: null }, { cookie: ownerCookie }),
    ])
    expect(await entryOf('sampling.plan.top_k')).toMatchObject({ override: null })
    expect(await entryOf('sampling.music.window')).toMatchObject({ override: null })
  })

  it('records nothing when the override does not change', async () => {
    const before = (await audits()).results.length
    const again = await put('cfg_scale', { value: 3 }, { cookie: ownerCookie })
    expect(await again.json()).toMatchObject({ changed: false })
    expect((await audits()).results.length).toBe(before)
  })
})
