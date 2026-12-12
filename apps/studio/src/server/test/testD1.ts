/**
 * Test helper: a real SQLite database with every studio migration applied, behind the slice of the
 * D1 API the repositories use, Drizzle included. Tests only.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type { D1Like } from '../db/d1Like'

const migrations = fileURLToPath(new URL('../../../migrations/', import.meta.url).href)

/** The slice of D1 the repositories use: statements and batches. */
export type TestDatabase = D1Like & Pick<D1Database, 'batch'>

export const migratedTestDatabase = (): TestDatabase => {
  const database = new DatabaseSync(':memory:')
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .toSorted()) {
    database.exec(readFileSync(migrations + file, 'utf8'))
  }
  const statement = (query: string, values: SQLInputValue[]) => ({
    bind: (...next: SQLInputValue[]) => statement(query, next),
    all: async () => ({ results: database.prepare(query).all(...values) }),
    first: async () => database.prepare(query).get(...values) ?? null,
    // Drizzle reads rows as arrays of values.
    raw: async () => {
      const prepared = database.prepare(query)
      prepared.setReturnArrays(true)
      return prepared.all(...values)
    },
    run: async () => {
      const result = database.prepare(query).run(...values)
      return { ...result, meta: { changes: Number(result.changes) } }
    },
  })
  type Statement = ReturnType<typeof statement>
  // A batch runs its statements in one transaction, as D1 does: all of them, or none. D1 runs
  // batches one after another, so two sent at once wait their turn here too.
  let previous: Promise<unknown> = Promise.resolve()
  const runBatch = async (statements: ReadonlyArray<Statement>) => {
    database.exec('BEGIN')
    try {
      const results = []
      for (const each of statements) results.push(await each.run())
      database.exec('COMMIT')
      return results
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }
  const batch = (statements: ReadonlyArray<Statement>) => {
    const turn = previous.then(
      () => runBatch(statements),
      () => runBatch(statements),
    )
    previous = turn.catch(() => undefined)
    return turn
  }
  return {
    prepare: (query: string) => statement(query, []),
    batch,
  } as unknown as TestDatabase
}
