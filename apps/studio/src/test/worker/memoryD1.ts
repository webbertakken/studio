/**
 * A D1 in the memory of the test, for a test that asks hundreds of times and would else wait for another process each
 * time. It is the same SQLite with D1's own rules on top; `memoryBindings.test.ts` holds the two side by side. It counts
 * no rows read. Tests only.
 */
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { D1_MAX_BOUND_PARAMETERS } from '../../shared/kernel'

type Own = { readonly sql: string; readonly values: readonly SQLInputValue[] }

const valueOf = (value: unknown): SQLInputValue => {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === null || typeof value === 'string' || typeof value === 'number') return value
  throw new Error(`D1_TYPE_ERROR: Type '${typeof value}' not supported`)
}

export const memoryD1 = (): D1Database => {
  const database = new DatabaseSync(':memory:')
  const prepared = new Map<string, StatementSync>()
  const own = new WeakMap<object, Own>()
  const changesSoFar = database.prepare('SELECT total_changes() AS n')
  const changes = (): number => Number(changesSoFar.get()?.n ?? 0)

  const prepare = (sql: string): StatementSync => {
    const known = prepared.get(sql)
    if (known !== undefined) return known
    const statement = database.prepare(sql)
    if (sql.slice(statement.sourceSQL.length).trim() !== '')
      throw new Error('one statement at a time: SQLite would leave out the others')
    prepared.set(sql, statement)
    return statement
  }

  const asked = <Value>({ sql, values }: Own, work: (statement: StatementSync) => Value): Value => {
    if (values.length > D1_MAX_BOUND_PARAMETERS)
      throw new Error(`D1_ERROR: too many SQL variables: ${values.length}: SQLITE_ERROR`)
    try {
      return work(prepare(sql))
    } catch (error) {
      throw new Error(`D1_ERROR: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      })
    }
  }

  const all = (one: Own) => {
    const before = changes()
    const results = asked(one, (statement) => {
      statement.setReturnArrays(false)
      return statement.all(...one.values).map((row) => ({ ...row }))
    })
    return { success: true, results, meta: { changes: changes() - before } }
  }

  const raw = (one: Own, { columnNames = false }: { readonly columnNames?: boolean } = {}) =>
    asked(one, (statement) => {
      statement.setReturnArrays(true)
      const rows: unknown[] = statement.all(...one.values)
      return columnNames ? [statement.columns().map(({ name }) => name), ...rows] : rows
    })

  const first = (one: Own, column?: string): unknown => {
    const [row] = all(one).results
    if (row === undefined) return null
    if (column === undefined) return row
    if (!(column in row)) throw new Error('D1_COLUMN_NOTFOUND: Column not found')
    return row[column]
  }

  const statement = (sql: string, values: readonly SQLInputValue[]): D1PreparedStatement => {
    const told = { sql, values }
    const made = {
      bind: (...next: readonly unknown[]) => statement(sql, next.map(valueOf)),
      all: async () => all(told),
      run: async () => all(told),
      raw: async (option?: { readonly columnNames?: boolean }) => raw(told, option),
      first: async (column?: string) => first(told, column),
    } as unknown as D1PreparedStatement
    own.set(made, told)
    return made
  }

  /** All of them or none. Nothing here waits, so no other statement comes in between. */
  const batch = (statements: readonly object[]) => {
    database.exec('BEGIN')
    try {
      const results = statements.map((one) => {
        const told = own.get(one)
        if (told === undefined) throw new Error('a batch takes only statements of its own D1')
        return all(told)
      })
      database.exec('COMMIT')
      return results
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }

  return {
    prepare: (sql: string) => statement(sql, []),
    batch: async (statements: readonly object[]) => batch(statements),
    exec: async (sql: string) => database.exec(sql),
  } as unknown as D1Database
}
