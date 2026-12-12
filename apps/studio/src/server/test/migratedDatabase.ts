/**
 * A real SQLite database with every studio migration applied, behind the slice of the D1 API the
 * raw-SQL repositories use (`prepare`, `bind`, `all`, `first`, `run`). Test-only.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const migrations = fileURLToPath(new URL('../../../migrations/graphics/', import.meta.url))

export type MigratedDatabase = {
  readonly d1: Pick<D1Database, 'prepare'>
  readonly sqlite: DatabaseSync
}

export const migratedDatabase = (): MigratedDatabase => {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .toSorted()) {
    sqlite.exec(readFileSync(migrations + file, 'utf8'))
  }
  const statement = (query: string, values: SQLInputValue[]) => ({
    bind: (...next: SQLInputValue[]) => statement(query, next),
    all: async () => ({ results: sqlite.prepare(query).all(...values) }),
    first: async () => sqlite.prepare(query).get(...values) ?? null,
    run: async () => sqlite.prepare(query).run(...values),
  })
  const d1 = { prepare: (query: string) => statement(query, []) } as unknown as Pick<
    D1Database,
    'prepare'
  >
  return { d1, sqlite }
}
