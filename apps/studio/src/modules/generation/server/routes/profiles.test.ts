/**
 * Contract + validation tests for the task-profile registry routes.
 * Uses the shared in-memory registry database so the round-trip
 * exercises real SQL, the JSON columns, and the compatibility
 * predicate (`requiredFields ⊆ model.exposedFields`).
 */
import { decodedBody } from '../../../../shared/kernel'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { studioModels } from '../../../../server/db/graphicsSchema'
import { adminPermissions } from '../../../../shared/auth/permissionFixtures'
import { decodeProfilesAnswer, decodeProfileView } from '../../../../shared/registry/views'
import type { GraphicsApp } from '../types'
import { gameSettingsRoutes } from './gameSettings'
import { profilesRoutes } from './profiles'
import { makeRegistryDatabase, type RegistryTestDatabase } from './test/registryTestDatabase'

function makeApp(database: RegistryTestDatabase) {
  const app = new Hono<GraphicsApp>()
    .use('*', async (c, next) => {
      c.set('database', database as never)
      c.set('permissions', adminPermissions())
      await next()
    })
    .route('/', profilesRoutes)
    .route('/', gameSettingsRoutes)
  app.onError((err, c) => c.json({ error: err.message }, 500))
  return app
}

/** Insert a model row directly (no HTTP / no static-check fetch). */
async function insertModel(
  database: RegistryTestDatabase,
  overrides: Partial<typeof studioModels.$inferInsert> & { id: string },
) {
  await database
    .insert(studioModels)
    .values({
      displayName: overrides.id,
      kind: 'image',
      engine: 'sd-cpp',
      supportedFieldsJson: JSON.stringify(['prompt', 'widthHeight', 'negativePrompt']),
      exposedFieldsJson: JSON.stringify(['prompt', 'widthHeight', 'negativePrompt']),
      ...overrides,
    })
    .run()
}

const VALID_PROFILE = {
  id: 'image-t2i-square-1024',
  displayName: 'Image t2i 1024²',
  kind: 'image',
  requiredFields: ['prompt', 'widthHeight'],
  outputs: { width: 1024, height: 1024, ext: 'webp' },
  settings: { steps: 28 },
} as const

describe('POST /profiles', () => {
  it('creates a profile and returns it with an empty compatible set', async () => {
    const app = makeApp(makeRegistryDatabase())
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    expect(response.status).toBe(201)
    const view = await response.json<Record<string, unknown>>()
    expect(view.id).toBe('image-t2i-square-1024')
    expect(view.compatibleModelIds).toEqual([])
    expect(view.outputs).toEqual({ width: 1024, height: 1024, ext: 'webp' })
  })

  it('computes compatibleModelIds from exposed ⊇ required', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, { id: 'flux1-dev' })
    await insertModel(database, {
      id: 'narrow-model',
      exposedFieldsJson: JSON.stringify(['prompt']),
    })
    const app = makeApp(database)
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    const view = await response.json<{ compatibleModelIds: string[] }>()
    expect(view.compatibleModelIds).toEqual(['flux1-dev'])
  })

  it('rejects a required slug that is not valid for the kind', async () => {
    const app = makeApp(makeRegistryDatabase())
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, requiredFields: ['prompt', 'temperature'] }),
    })
    expect(response.status).toBe(400)
  })

  it('rejects a missing displayName', async () => {
    const app = makeApp(makeRegistryDatabase())
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, displayName: '   ' }),
    })
    expect(response.status).toBe(400)
  })

  it('rejects an unknown kind', async () => {
    const app = makeApp(makeRegistryDatabase())
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, kind: 'hologram' }),
    })
    expect(response.status).toBe(400)
  })

  it('409s on a duplicate id', async () => {
    const app = makeApp(makeRegistryDatabase())
    const post = () =>
      app.request('/profiles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(VALID_PROFILE),
      })
    await post()
    expect((await post()).status).toBe(409)
  })

  it('rejects a defaultModelId that does not expose every required field', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, {
      id: 'too-narrow',
      exposedFieldsJson: JSON.stringify(['prompt']),
    })
    const app = makeApp(database)
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, defaultModelId: 'too-narrow' }),
    })
    expect(response.status).toBe(400)
  })

  it('rejects a defaultModelId whose kind mismatches', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, {
      id: 'an-llm',
      kind: 'llm',
      exposedFieldsJson: JSON.stringify(['prompt', 'widthHeight', 'messages']),
    })
    const app = makeApp(database)
    const response = await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, defaultModelId: 'an-llm' }),
    })
    expect(response.status).toBe(400)
  })
})

describe('GET /profiles', () => {
  it('returns an empty list initially', async () => {
    const app = makeApp(makeRegistryDatabase())
    const response = await app.request('/profiles')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ profiles: [] })
  })

  it('filters by kind', async () => {
    const app = makeApp(makeRegistryDatabase())
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: 'llm-chat',
        displayName: 'LLM chat',
        kind: 'llm',
        requiredFields: ['messages', 'maxTokens'],
      }),
    })
    const imageOnly = await (
      await app.request('/profiles?kind=image')
    ).json<{
      profiles: unknown[]
    }>()
    const llmOnly = await (
      await app.request('/profiles?kind=llm')
    ).json<{
      profiles: unknown[]
    }>()
    expect(imageOnly.profiles).toHaveLength(1)
    expect(llmOnly.profiles).toHaveLength(1)
  })
})

describe('GET /profiles/:id', () => {
  it('404s when missing', async () => {
    const app = makeApp(makeRegistryDatabase())
    expect((await app.request('/profiles/nope')).status).toBe(404)
  })
})

describe('PATCH /profiles/:id', () => {
  it('merges the body and recomputes compatibility', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, { id: 'flux1-dev' })
    const app = makeApp(database)
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    const patch = await app.request('/profiles/image-t2i-square-1024', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Renamed' }),
    })
    expect(patch.status).toBe(200)
    const view = await patch.json<{ displayName: string; compatibleModelIds: string[] }>()
    expect(view.displayName).toBe('Renamed')
    expect(view.compatibleModelIds).toEqual(['flux1-dev'])
  })

  it('404s when patching a missing profile', async () => {
    const app = makeApp(makeRegistryDatabase())
    const patch = await app.request('/profiles/nope', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'x' }),
    })
    expect(patch.status).toBe(404)
  })

  it('rejects a patch that introduces an out-of-kind required slug', async () => {
    const app = makeApp(makeRegistryDatabase())
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    const patch = await app.request('/profiles/image-t2i-square-1024', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requiredFields: ['prompt', 'topP'] }),
    })
    expect(patch.status).toBe(400)
  })
})

describe('DELETE /profiles/:id', () => {
  it('deletes an unreferenced profile', async () => {
    const app = makeApp(makeRegistryDatabase())
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_PROFILE),
    })
    expect(
      (await app.request('/profiles/image-t2i-square-1024', { method: 'DELETE' })).status,
    ).toBe(200)
    expect((await app.request('/profiles/image-t2i-square-1024')).status).toBe(404)
  })

  it('404s when deleting a missing profile', async () => {
    const app = makeApp(makeRegistryDatabase())
    expect((await app.request('/profiles/nope', { method: 'DELETE' })).status).toBe(404)
  })

  it('409s when the profile is referenced by a per-game setting', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, { id: 'flux1-dev' })
    const app = makeApp(database)
    await app.request('/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_PROFILE, defaultModelId: 'flux1-dev' }),
    })
    await app.request('/games/game-of-elements/settings/creature-t2', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profileId: 'image-t2i-square-1024', modelId: 'flux1-dev' }),
    })
    const del = await app.request('/profiles/image-t2i-square-1024', { method: 'DELETE' })
    expect(del.status).toBe(409)
    const body = await del.json<{ referencedBy: string[] }>()
    expect(body.referencedBy).toContain('game-of-elements:creature-t2')
  })
})

describe('the answers the Settings UI reads', () => {
  it('decode through the shared registry decoders', async () => {
    const database = makeRegistryDatabase()
    await insertModel(database, { id: 'flux1-dev' })
    const app = makeApp(database)
    const created = await decodedBody(
      await app.request('/profiles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(VALID_PROFILE),
      }),
      decodeProfileView,
    )
    const listed = await decodedBody(await app.request('/profiles'), decodeProfilesAnswer)

    expect(created).toMatchObject({ ok: true, value: { compatibleModelIds: ['flux1-dev'] } })
    expect(listed).toMatchObject({ ok: true, value: { profiles: [{ id: VALID_PROFILE.id }] } })
  })
})
