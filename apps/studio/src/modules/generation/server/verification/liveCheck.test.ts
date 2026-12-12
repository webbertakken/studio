import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { studioModels } from '../../../../server/db/graphicsSchema'
import { makeRegistryDatabase } from '../routes/test/registryTestDatabase'
import { writeLiveCheckResult } from './liveCheck'

async function seedModel(database: ReturnType<typeof makeRegistryDatabase>, id: string) {
  await database
    .insert(studioModels)
    .values({ id, displayName: id, kind: 'image', engine: 'sd-cpp' })
    .run()
}

describe('writeLiveCheckResult', () => {
  it('stamps liveCheckJson on the model row', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev')
    await writeLiveCheckResult(database as GraphicsDatabase, 'flux1-dev', {
      ok: true,
      ranAt: '2026-07-05T00:00:00.000Z',
      sampleAssetKey: '_verification/image/verify-flux1-dev-1',
    })
    const row = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, 'flux1-dev'))
      .get()
    const parsed: unknown = JSON.parse(row!.liveCheckJson!)
    expect(parsed).toMatchObject({
      ok: true,
      ranAt: '2026-07-05T00:00:00.000Z',
      sampleAssetKey: '_verification/image/verify-flux1-dev-1',
    })
  })

  it('records a failure result too', async () => {
    const database = makeRegistryDatabase()
    await seedModel(database, 'flux1-dev')
    await writeLiveCheckResult(database as GraphicsDatabase, 'flux1-dev', {
      ok: false,
      ranAt: '2026-07-05T00:00:00.000Z',
      error: 'worker timed out',
    })
    const row = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, 'flux1-dev'))
      .get()
    expect(JSON.parse(row!.liveCheckJson!)).toMatchObject({ ok: false, error: 'worker timed out' })
  })

  it('is a no-op update when the model id does not exist', async () => {
    const database = makeRegistryDatabase()
    await expect(
      writeLiveCheckResult(database as GraphicsDatabase, 'ghost', {
        ok: true,
        ranAt: '2026-07-05T00:00:00.000Z',
      }),
    ).resolves.toBeUndefined()
  })
})
