// Rules: information-architecture.md (Make: GET /playground/modes decides which modes can run).
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { migratedTestDatabase } from '../../../../server/test/testD1'
import { decodeValue } from '../../../../shared/kernel/testing'
import { MakeModes } from '../../../../shared/types/playground'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { modeRoutes } from './modes'
import type { PlaygroundApp } from './types'

const studio = async (enabledKinds: ReadonlyArray<string>) => {
  const database = migratedTestDatabase()
  await database.prepare('UPDATE studioModels SET enabled = 0').run()
  for (const kind of enabledKinds) {
    await database
      .prepare(
        "INSERT INTO studioModels (id, displayName, kind, engine, enabled) VALUES (?, ?, ?, 'test', 1)",
      )
      .bind(`${kind}-model`, kind, kind)
      .run()
  }
  const roles = {
    roles: { defaults: async () => ({ generate: 'z-image-turbo', change: null, remove: null }) },
  } as unknown as RunRoleDependencies
  const app = new Hono<PlaygroundApp>()
    .use('/*', async (c, next) => {
      c.set('runRoleDeps', roles)
      await next()
    })
    .route('/', modeRoutes)
  return { app, database }
}

const modesOf = async (enabledKinds: ReadonlyArray<string>, keys: Record<string, string> = {}) => {
  const { app, database } = await studio(enabledKinds)
  const response = await app.request('/modes', {}, { STUDIO_DB: database, ...keys })
  expect(response.status).toBe(200)
  return decodeValue(MakeModes.decode, await response.json())
}

describe('GET /modes', () => {
  it('readies Image by its generate default and names the rest as needing setup', async () => {
    expect(await modesOf([])).toEqual({
      ready: ['image'],
      needsSetup: ['edit', 'svg', '3d', 'sound', 'music'],
    })
  })

  it('readies SVG and Sound by enabled models, and Music by the Apiframe key', async () => {
    const modes = await modesOf(['svg', 'sound'], { APIFRAME_API_KEY: 'key' })
    expect(modes.ready).toEqual(['image', 'svg', 'sound', 'music'])
  })

  it('readies 3D by an enabled mesh model', async () => {
    expect((await modesOf(['mesh'])).ready).toEqual(['image', '3d'])
  })

  it('readies Sound by the ElevenLabs key alone; a blank key is no key', async () => {
    expect((await modesOf([], { ELEVENLABS_API_KEY: 'key' })).ready).toContain('sound')
    expect((await modesOf([], { ELEVENLABS_API_KEY: '  ' })).ready).not.toContain('sound')
  })
})
