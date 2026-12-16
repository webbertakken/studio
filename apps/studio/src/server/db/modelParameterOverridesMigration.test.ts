// Rules: migrations/0016_model_parameter_overrides.sql (the team's overrides move into their own rows, each value as
// it was; the old column goes; a model's removal takes its overrides with it).
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const MIGRATIONS = fileURLToPath(new URL('../../../migrations/', import.meta.url).href)
const THIS = '0016_model_parameter_overrides.sql'

const applied = (sqlite: DatabaseSync, keep: (file: string) => boolean) => {
  for (const file of readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql') && keep(name))
    .toSorted()) {
    sqlite.exec(readFileSync(MIGRATIONS + file, 'utf8'))
  }
}

/** A database migrated up to this migration, with `overrides` set as the team's, then migrated. */
const migratedWith = (overrides: Record<string, unknown>) => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  applied(sqlite, (file) => file < THIS)
  sqlite
    .prepare('UPDATE studioModels SET parameterOverridesJson = ? WHERE id = ?')
    .run(JSON.stringify(overrides), 'ace-music-v1-flash')
  applied(sqlite, (file) => file >= THIS)
  return sqlite
}

const rowsOf = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'SELECT modelId, holderKind, holderId, key, valueJson FROM modelParameterOverride ORDER BY key',
    )
    .all()

describe('the model parameter overrides migration', () => {
  it("moves each of the team's overrides into a row, its value as it was", () => {
    const sqlite = migratedWith({ cfg_scale: 3, sampler: 'euler', abc: false, streaming: true })
    expect(rowsOf(sqlite)).toEqual([
      {
        modelId: 'ace-music-v1-flash',
        holderKind: 'team',
        holderId: '',
        key: 'abc',
        valueJson: 'false',
      },
      {
        modelId: 'ace-music-v1-flash',
        holderKind: 'team',
        holderId: '',
        key: 'cfg_scale',
        valueJson: '3',
      },
      {
        modelId: 'ace-music-v1-flash',
        holderKind: 'team',
        holderId: '',
        key: 'sampler',
        valueJson: '"euler"',
      },
      {
        modelId: 'ace-music-v1-flash',
        holderKind: 'team',
        holderId: '',
        key: 'streaming',
        valueJson: 'true',
      },
    ])
  })

  it('keeps a dotted key and a fraction as they were', () => {
    const sqlite = migratedWith({ 'sampling.music.top_p': 0.85 })
    expect(rowsOf(sqlite)).toMatchObject([{ key: 'sampling.music.top_p', valueJson: '0.85' }])
  })

  it('drops the old column', () => {
    const sqlite = migratedWith({})
    const columns = sqlite.prepare('PRAGMA table_info(studioModels)').all() as { name: string }[]
    expect(columns.map((column) => column.name)).not.toContain('parameterOverridesJson')
  })

  it("removes a model's overrides with the model", () => {
    const sqlite = migratedWith({ cfg_scale: 3 })
    sqlite.prepare('DELETE FROM studioModels WHERE id = ?').run('ace-music-v1-flash')
    expect(rowsOf(sqlite)).toEqual([])
  })

  it('refuses a team override that names a holder, and a holder of another kind', () => {
    const sqlite = migratedWith({})
    const insert = sqlite.prepare(
      "INSERT INTO modelParameterOverride VALUES ('ace-music-v1-flash', ?, ?, 'cfg_scale', '2', 'now')",
    )
    expect(() => insert.run('team', 'someone')).toThrow('CHECK constraint failed')
    expect(() => insert.run('member', '')).toThrow('CHECK constraint failed')
    expect(() => insert.run('agent', 'someone')).toThrow('CHECK constraint failed')
  })
})
