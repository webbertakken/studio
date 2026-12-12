// Rules: migrations/0009_seed_ideogram_4_6_dev.sql (a fresh studio holds the model production holds).
import { describe, expect, it } from 'vitest'
import { migratedDatabase } from '../test/migratedDatabase'

describe('the Ideogram 4.6 dev seed', () => {
  it('registers the model on the torch engine, enabled, at its measured budget', () => {
    const { sqlite } = migratedDatabase()

    const row = sqlite
      .prepare(
        "SELECT kind, engine, vramGbEstimate, cliDefaultsJson, enabled FROM studioModels WHERE id = 'ideogram-4.6-dev'",
      )
      .get() as Record<string, unknown> | undefined

    expect(row).toMatchObject({ kind: 'image', engine: 'torch', vramGbEstimate: 13, enabled: 1 })
    expect(JSON.parse(String(row?.cliDefaultsJson))).toMatchObject({
      pipeline: 'ideogram46',
      maxVramGib: 12.5,
      steps: 12,
    })
  })
})
