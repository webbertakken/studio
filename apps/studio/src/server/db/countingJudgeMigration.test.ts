// Rules: migrations/0040_seed_counting_judge.sql (docs/specs/009-generation/audio-judges.md, "The judges").
import { describe, expect, it } from 'vitest'
import { isJudgePipeline } from '../../shared/types/worker'
import { migratedDatabase } from '../test/migratedDatabase'

const JUDGE_ROW =
  "SELECT kind, engine, vramGbEstimate, filesJson, cliDefaultsJson, supportedFieldsJson, enabled FROM studioModels WHERE id = 'counting-judge'"

describe('the counting judge seed', () => {
  it('registers an enabled judge whose budget its estimate covers', () => {
    const { sqlite } = migratedDatabase()

    const row = sqlite.prepare(JUDGE_ROW).get() as Record<string, unknown> | undefined
    const cli = JSON.parse(String(row?.cliDefaultsJson)) as { pipeline: string; maxVramGib: number }

    expect(row).toMatchObject({ kind: 'audio_judge', engine: 'torch', filesJson: '[]', enabled: 1 })
    expect(isJudgePipeline(cli.pipeline)).toBe(true)
    expect(Number(row?.vramGbEstimate)).toBeGreaterThanOrEqual(cli.maxVramGib)
  })

  it('writes no notes', () => {
    const { sqlite } = migratedDatabase()

    const row = sqlite.prepare(JUDGE_ROW).get() as Record<string, unknown> | undefined

    expect(JSON.parse(String(row?.supportedFieldsJson))).not.toContain('notes')
  })

  it('makes nobody a judge by itself', () => {
    const { sqlite } = migratedDatabase()

    const roles = sqlite.prepare('SELECT * FROM studioModelRoleDefaults').all() as {
      role: string
    }[]

    expect(roles.filter(({ role }) => role.startsWith('judge_'))).toEqual([])
  })
})
