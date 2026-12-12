/**
 * Unit tests for the offer-time settings resolver (Phase F.5).
 * Proves the layering precedence
 *   manifest defaults → model.defaultSettings → profile.settings → game overrides
 * and the fall-back to the manifest-only task when no per-game row exists.
 */
import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioGameSettings, studioModels, studioTaskProfiles } from '../../../server/db/graphicsSchema'
import type { GraphicsJob } from '../../../shared/games/types'
import { buildResolvedImageTask, loadResolvedGameBinding } from './imageTaskResolver'
import { makeRegistryDatabase } from './routes/test/registryTestDatabase'

type TestDatabase = ReturnType<typeof makeRegistryDatabase>

function makeJob(overrides: Partial<GraphicsJob> = {}): GraphicsJob {
  return {
    id: 'job-1',
    name: 'Golem',
    categories: { tier: 'T2' },
    assetName: 'game-of-elements/creatures/t2-golem',
    ext: 'webp',
    defaultModel: 'flux1-dev',
    vramGbEstimate: 12,
    status: 'pending',
    attempts: 0,
    ...overrides,
  }
}

async function seedModel(database: TestDatabase, id: string, defaultSettings: object) {
  await database
    .insert(studioModels)
    .values({
      id,
      displayName: id,
      kind: 'image',
      engine: 'sd-cpp',
      exposedFieldsJson: JSON.stringify(['prompt', 'widthHeight', 'initImage', 'denoise', 'steps']),
      supportedFieldsJson: JSON.stringify([
        'prompt',
        'widthHeight',
        'initImage',
        'denoise',
        'steps',
      ]),
      defaultSettingsJson: JSON.stringify(defaultSettings),
    })
    .run()
}

async function seedProfile(database: TestDatabase, id: string, settings: object, model: string) {
  await database
    .insert(studioTaskProfiles)
    .values({
      id,
      displayName: id,
      kind: 'image',
      requiredFieldsJson: JSON.stringify(['prompt', 'widthHeight']),
      settingsJson: JSON.stringify(settings),
      defaultModelId: model,
    })
    .run()
}

async function seedBinding(
  database: TestDatabase,
  profileKey: string,
  profileId: string,
  modelId: string | null,
  overrides: object,
) {
  await database
    .insert(studioGameSettings)
    .values({
      gameId: 'game-of-elements',
      profileKey,
      profileId,
      modelId,
      overridesJson: JSON.stringify(overrides),
    })
    .run()
}

const REQUEST_URL = 'https://studio.example/graphics/api/jobs/promote'

describe('loadResolvedGameBinding', () => {
  it('returns null when no per-game row exists', async () => {
    const database = makeRegistryDatabase()
    const binding = await loadResolvedGameBinding(
      database as GraphicsDatabase,
      'game-of-elements',
      'creature-t2',
    )
    expect(binding).toBeNull()
  })

  it('layers model < profile < overrides (highest wins)', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev', { steps: 20, cfgScale: 1 })
    await seedProfile(database, 'p-t2', { steps: 28 }, 'flux1-dev')
    await seedBinding(database, 'creature-t2', 'p-t2', 'flux1-dev', { steps: 40 })
    const binding = await loadResolvedGameBinding(
      database as GraphicsDatabase,
      'game-of-elements',
      'creature-t2',
    )
    expect(binding).not.toBeNull()
    expect(binding!.modelId).toBe('flux1-dev')
    // override (40) beats profile (28) beats model (20); model-only cfgScale survives.
    expect(binding!.settings.steps).toBe(40)
    expect(binding!.settings.cfgScale).toBe(1)
  })

  it('falls back to the profile default model when the row has no modelId', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev', { steps: 20 })
    await seedProfile(database, 'p-t2', {}, 'flux1-dev')
    await seedBinding(database, 'creature-t2', 'p-t2', null, {})
    const binding = await loadResolvedGameBinding(
      database as GraphicsDatabase,
      'game-of-elements',
      'creature-t2',
    )
    expect(binding!.modelId).toBe('flux1-dev')
    expect(binding!.settings.steps).toBe(20)
  })
})

describe('buildResolvedImageTask', () => {
  it('returns the manifest-only task when no per-game row exists', async () => {
    const database = makeRegistryDatabase()
    const job = makeJob({ defaultNegativePrompt: 'blurry' })
    const { task, modelId } = await buildResolvedImageTask(
      database as GraphicsDatabase,
      'game-of-elements',
      job,
      'a golem',
      REQUEST_URL,
    )
    expect(modelId).toBeNull()
    expect(task).toMatchObject({ kind: 'image', prompt: 'a golem', negativePrompt: 'blurry' })
  })

  it('applies the per-game override prompt + numeric knobs over the base', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev', { steps: 20 })
    await seedProfile(database, 'p-t2', { steps: 28 }, 'flux1-dev')
    await seedBinding(database, 'creature-t2', 'p-t2', 'flux1-dev', {
      prompt: 'operator prompt',
      steps: 40,
      negativePrompt: 'text, watermark',
    })
    const job = makeJob({ profileKey: 'creature-t2' })
    const { task, modelId } = await buildResolvedImageTask(
      database as GraphicsDatabase,
      'game-of-elements',
      job,
      'base prompt',
      REQUEST_URL,
    )
    expect(modelId).toBe('flux1-dev')
    expect(task.prompt).toBe('operator prompt')
    expect(task.steps).toBe(40)
    expect(task.negativePrompt).toBe('text, watermark')
  })

  it('resolves a bare init-image override path to an absolute public URL', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev-i2i', {})
    await seedProfile(database, 'p-t3', {}, 'flux1-dev-i2i')
    await seedBinding(database, 'creature-t3', 'p-t3', 'flux1-dev-i2i', {
      initImageUrl: 'game-of-elements/creatures/t2-koi',
      denoise: 0.55,
    })
    const job = makeJob({ profileKey: 'creature-t3' })
    const { task } = await buildResolvedImageTask(
      database as GraphicsDatabase,
      'game-of-elements',
      job,
      'base prompt',
      REQUEST_URL,
    )
    expect(task.initImageUrl).toBe(
      'https://studio.example/graphics/api/assets/game-of-elements/creatures/t2-koi/latest.webp',
    )
    expect(task.denoise).toBe(0.55)
  })

  it('keeps an absolute init-image override URL untouched', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev-i2i', {})
    await seedProfile(database, 'p-t3', {}, 'flux1-dev-i2i')
    await seedBinding(database, 'creature-t3', 'p-t3', 'flux1-dev-i2i', {
      initImageUrl: 'https://cdn.example/seed.webp',
    })
    const job = makeJob({ profileKey: 'creature-t3' })
    const { task } = await buildResolvedImageTask(
      database as GraphicsDatabase,
      'game-of-elements',
      job,
      'p',
      REQUEST_URL,
    )
    expect(task.initImageUrl).toBe('https://cdn.example/seed.webp')
  })
})
