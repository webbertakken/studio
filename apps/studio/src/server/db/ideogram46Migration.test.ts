// Rules: migrations/0009_seed_ideogram_4_6_dev.sql (a fresh studio holds the model production holds) and
// migrations/0011_ideogram_vram_estimate.sql (its estimate matches its budget).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { migratedDatabase } from '../test/migratedDatabase'

const IDEOGRAM_ROW =
  "SELECT kind, engine, vramGbEstimate, cliDefaultsJson, enabled FROM studioModels WHERE id = 'ideogram-4.6-dev'"

const estimateMigration = readFileSync(
  fileURLToPath(
    new URL('../../../migrations/0011_ideogram_vram_estimate.sql', import.meta.url).href,
  ),
  'utf8',
)

describe('the Ideogram 4.6 dev seed', () => {
  it('registers the model on the torch engine, enabled, at its measured budget', () => {
    const { sqlite } = migratedDatabase()

    const row = sqlite.prepare(IDEOGRAM_ROW).get() as Record<string, unknown> | undefined

    expect(row).toMatchObject({ kind: 'image', engine: 'torch', vramGbEstimate: 12.5, enabled: 1 })
    expect(JSON.parse(String(row?.cliDefaultsJson))).toMatchObject({
      pipeline: 'ideogram46',
      maxVramGib: 12.5,
      steps: 12,
    })
  })

  it('keeps an estimate an owner set on Models', () => {
    const { sqlite } = migratedDatabase()
    sqlite.exec("UPDATE studioModels SET vramGbEstimate = 14 WHERE id = 'ideogram-4.6-dev'")

    sqlite.exec(estimateMigration)

    expect(sqlite.prepare(IDEOGRAM_ROW).get()).toMatchObject({ vramGbEstimate: 14 })
  })
})
