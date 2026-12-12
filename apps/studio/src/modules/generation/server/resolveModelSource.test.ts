import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioModels } from '../../../server/db/graphicsSchema'
import { resolveModelSourceFromDatabase } from './resolveModelSource'
import { makeRegistryDatabase } from './routes/test/registryTestDatabase'

async function seed(
  database: ReturnType<typeof makeRegistryDatabase>,
  overrides: Partial<typeof studioModels.$inferInsert> & { id: string },
) {
  await database
    .insert(studioModels)
    .values({
      displayName: overrides.id,
      kind: 'image',
      engine: 'sd-cpp',
      filesJson: JSON.stringify([
        { role: 'diffusion-model', url: 'https://x/a.gguf', filename: 'a.gguf' },
      ]),
      cliDefaultsJson: JSON.stringify({
        cfgScale: 1,
        steps: 28,
        width: 1024,
        height: 1024,
        samplingMethod: 'euler',
      }),
      ...overrides,
    })
    .run()
}

describe('resolveModelSourceFromDatabase', () => {
  it('turns an enabled row into a WorkerModelSource', async () => {
    const database = makeRegistryDatabase()
    await seed(database, { id: 'flux1-dev' })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'flux1-dev')
    expect(source).not.toBeNull()
    expect(source!.engine).toBe('sd-cpp')
    expect(source!.files).toHaveLength(1)
    expect(source!.cliDefaults).toMatchObject({
      cfgScale: 1,
      steps: 28,
      width: 1024,
      height: 1024,
      samplingMethod: 'euler',
    })
  })

  it('passes the shared-card memory budget flags through', async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'shared-card-removal',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 6,
        steps: 30,
        width: 1024,
        height: 768,
        samplingMethod: 'euler',
        offloadToCpu: true,
        mmap: true,
        maxVramGib: 12,
      }),
    })
    const source = await resolveModelSourceFromDatabase(
      database as GraphicsDatabase,
      'shared-card-removal',
    )
    expect(source!.cliDefaults).toMatchObject({ offloadToCpu: true, mmap: true, maxVramGib: 12 })
  })

  it('drops a malformed memory budget rather than guessing', async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'bad-budget',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 1,
        steps: 1,
        width: 1,
        height: 1,
        mmap: 'yes',
        maxVramGib: -2,
      }),
    })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'bad-budget')
    expect(source!.cliDefaults.mmap).toBeUndefined()
    expect(source!.cliDefaults.maxVramGib).toBeUndefined()
  })

  it('passes how long a worker keeps the model warm through (worker-pool.md, Warm models)', async () => {
    const database = makeRegistryDatabase()
    const warm = (keepWarmSeconds: unknown) =>
      JSON.stringify({ cfgScale: 1, steps: 4, width: 512, height: 512, keepWarmSeconds })
    await seed(database, { id: 'warm', cliDefaultsJson: warm(300) })
    await seed(database, { id: 'zero', cliDefaultsJson: warm(0) })
    await seed(database, { id: 'half', cliDefaultsJson: warm(2.5) })
    await seed(database, { id: 'text', cliDefaultsJson: warm('300') })
    const read = async (id: string) =>
      (await resolveModelSourceFromDatabase(database as GraphicsDatabase, id))?.cliDefaults
        .keepWarmSeconds
    expect(await read('warm')).toBe(300)
    expect(await read('zero')).toBeUndefined()
    expect(await read('half')).toBeUndefined()
    expect(await read('text')).toBeUndefined()
  })

  it("passes a chat model's context size and chat template variables through", async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'vision-chat',
      engine: 'llama-cpp',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 0,
        steps: 0,
        width: 0,
        height: 0,
        contextSize: 16384,
        chatTemplateKwargs: { enable_thinking: false },
      }),
    })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'vision-chat')
    expect(source!.cliDefaults).toMatchObject({
      contextSize: 16384,
      chatTemplateKwargs: { enable_thinking: false },
    })
  })

  it('drops a malformed context size or chat template variables', async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'bad-chat',
      engine: 'llama-cpp',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 0,
        steps: 0,
        width: 0,
        height: 0,
        contextSize: 1.5,
        chatTemplateKwargs: ['enable_thinking'],
      }),
    })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'bad-chat')
    expect(source!.cliDefaults.contextSize).toBeUndefined()
    expect(source!.cliDefaults.chatTemplateKwargs).toBeUndefined()
  })

  it("passes an image model's torch pipeline through", async () => {
    const database = makeRegistryDatabase()
    const cliDefaults = {
      cfgScale: 1,
      steps: 12,
      width: 1024,
      height: 1024,
      pipeline: 'ideogram46',
      maxVramGib: 12.5,
    }
    await seed(database, {
      id: 'ideogram-4.6-dev',
      kind: 'image',
      engine: 'torch',
      filesJson: '[]',
      cliDefaultsJson: JSON.stringify(cliDefaults),
    })
    const source = await resolveModelSourceFromDatabase(
      database as GraphicsDatabase,
      'ideogram-4.6-dev',
    )
    expect(source).toEqual({ engine: 'torch', files: [], cliDefaults })
  })

  it("passes a mesh model's pipeline and GLB shape through, dropping what is malformed", async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'pixal3d',
      kind: 'mesh',
      engine: 'torch',
      filesJson: '[]',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 7.5,
        steps: 12,
        width: 1024,
        height: 1024,
        pipeline: 'pixal3d',
        maxVramGib: 16.5,
        resolution: 1024,
        lowVram: true,
        decimationTarget: 40000,
        textureSize: 1024,
      }),
    })
    await seed(database, {
      id: 'broken-mesh',
      kind: 'mesh',
      engine: 'torch',
      filesJson: '[]',
      cliDefaultsJson: JSON.stringify({
        cfgScale: 7.5,
        steps: 12,
        width: 1024,
        height: 1024,
        pipeline: 'sf3d',
        resolution: 10.5,
        lowVram: 'yes',
        decimationTarget: -1,
        textureSize: '1024',
      }),
    })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'pixal3d')
    expect(source).toEqual({
      engine: 'torch',
      files: [],
      cliDefaults: {
        cfgScale: 7.5,
        steps: 12,
        width: 1024,
        height: 1024,
        pipeline: 'pixal3d',
        maxVramGib: 16.5,
        resolution: 1024,
        lowVram: true,
        decimationTarget: 40000,
        textureSize: 1024,
      },
    })
    const broken = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'broken-mesh')
    expect(broken!.cliDefaults).toEqual({ cfgScale: 7.5, steps: 12, width: 1024, height: 1024 })
  })

  it("passes a sound model's roles and longest sound through (models-and-profiles.md, Sound model)", async () => {
    const database = makeRegistryDatabase()
    const files = ['tokenizer', 'text-encoder', 'conditioner', 'diffusion-model', 'vae'].map(
      (role) => ({ role, url: `https://hf.example/${role}.gguf`, filename: `${role}.gguf` }),
    )
    const cli = { cfgScale: 1, steps: 8, width: 0, height: 0 }
    await seed(database, {
      id: 'stable-audio-3-small-sfx',
      kind: 'sound',
      engine: 'sa3-cpp',
      filesJson: JSON.stringify(files),
      cliDefaultsJson: JSON.stringify({ ...cli, maxSeconds: 60 }),
    })
    await seed(database, {
      id: 'broken-sound',
      kind: 'sound',
      engine: 'sa3-cpp',
      filesJson: '[]',
      cliDefaultsJson: JSON.stringify({ ...cli, maxSeconds: '60' }),
    })

    const source = await resolveModelSourceFromDatabase(
      database as GraphicsDatabase,
      'stable-audio-3-small-sfx',
    )
    const broken = await resolveModelSourceFromDatabase(
      database as GraphicsDatabase,
      'broken-sound',
    )

    expect(source).toEqual({ engine: 'sa3-cpp', files, cliDefaults: { ...cli, maxSeconds: 60 } })
    expect(broken!.cliDefaults).toEqual(cli)
  })

  it('returns null for a missing model', async () => {
    const database = makeRegistryDatabase()
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'ghost')
    expect(source).toBeNull()
  })

  it('returns null for a disabled model (no silent half-built claim)', async () => {
    const database = makeRegistryDatabase()
    await seed(database, { id: 'flux1-dev', enabled: 0 })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'flux1-dev')
    expect(source).toBeNull()
  })

  it('returns null for an unrecognised engine slug', async () => {
    const database = makeRegistryDatabase()
    await seed(database, { id: 'weird', engine: 'made-up' })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'weird')
    expect(source).toBeNull()
  })

  it('defaults numeric cliDefaults to 0 when the JSON is malformed', async () => {
    const database = makeRegistryDatabase()
    await seed(database, { id: 'flux1-dev', cliDefaultsJson: 'not json' })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'flux1-dev')
    expect(source!.cliDefaults).toEqual({ cfgScale: 0, steps: 0, width: 0, height: 0 })
  })

  it('drops malformed file entries and files of an unknown role', async () => {
    const database = makeRegistryDatabase()
    await seed(database, {
      id: 'flux1-dev',
      filesJson: JSON.stringify([
        { role: 'vae' },
        { role: 'upscaler', url: 'u', filename: 'f' },
        { role: 'vae', url: 'u', filename: 'f' },
      ]),
    })
    const source = await resolveModelSourceFromDatabase(database as GraphicsDatabase, 'flux1-dev')
    expect(source!.files).toEqual([{ role: 'vae', url: 'u', filename: 'f' }])
  })
})
