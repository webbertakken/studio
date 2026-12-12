import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { makeStudioTestD1 } from './registryTestDatabase'

const MIGRATIONS = fileURLToPath(new URL('../../../../../../migrations/graphics', import.meta.url))

const SCHEMA =
  "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name"

type Query = (sql: string) => Promise<ReadonlyArray<Record<string, unknown>>>

/** Every object of the schema and every row of every table, in a stable order. */
async function contentsOf(query: Query) {
  const schema = await query(SCHEMA)
  const tables = schema.filter(({ type }) => type === 'table').map(({ name }) => String(name))
  const rows = await Promise.all(
    tables.map(async (name) => [name, await query(`SELECT * FROM "${name}" ORDER BY rowid`)]),
  )
  return { schema, rows: Object.fromEntries(rows) as Record<string, unknown> }
}

/** Seeded rows stamp `createdAt` and `updatedAt` with the replay's clock: compared, they never agree. */
const withoutClock = (contents: unknown): unknown =>
  JSON.parse(JSON.stringify(contents), (key, value: unknown) =>
    key === 'createdAt' || key === 'updatedAt' ? undefined : value,
  )

const d1Query =
  (database: D1Database): Query =>
  async (sql) =>
    (await database.prepare(sql).all()).results

/** The reference: every migration replayed, in order, into an empty database. */
function replayedMigrations(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:')
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'))
  for (const file of files.toSorted()) sqlite.exec(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'))
  return sqlite
}

describe('makeStudioTestD1', () => {
  it('holds every migration: the schema and seeded rows of a full replay', async () => {
    const reference = replayedMigrations()
    const expected = await contentsOf(async (sql) =>
      structuredClone(reference.prepare(sql).all() as Record<string, unknown>[]),
    )
    reference.close()

    const actual = await contentsOf(d1Query(makeStudioTestD1()))

    expect(actual.schema.length).toBeGreaterThan(0)
    expect(withoutClock(structuredClone(actual))).toEqual(withoutClock(expected))
  })

  it('hands out the same pristine database each call, its own: a write to one is absent from the next', async () => {
    const first = makeStudioTestD1()
    const pristine = await contentsOf(d1Query(first))
    await first.prepare('DELETE FROM studioModels').run()

    const second = makeStudioTestD1()

    expect(await contentsOf(d1Query(second))).toEqual(pristine)
    expect(await contentsOf(d1Query(first))).not.toEqual(pristine)
  })
})
