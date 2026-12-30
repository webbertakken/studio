/** `database`, and the rows its statements read: what a page or a sweep costs, whatever it answers. */
export const countedDatabase = (database: D1Database) => {
  const cost = { rows: 0 }
  /** D1 takes only its own statements in a batch. */
  const own = new WeakMap<D1PreparedStatement, D1PreparedStatement>()

  const add = <Row>(result: D1Result<Row>): D1Result<Row> => {
    cost.rows += result.meta.rows_read
    return result
  }

  const counting = (statement: D1PreparedStatement): D1PreparedStatement => {
    const counted = new Proxy(statement, {
      get: (target, name) => {
        if (name === 'bind') return (...values: unknown[]) => counting(target.bind(...values))
        if (name === 'all' || name === 'run') return async () => add(await target.all())
        // `first` and `raw` tell no cost, so their rows come from `all`: every column needs a name of its own.
        if (name === 'first') {
          return async (column?: string) => {
            const [row] = add(await target.all()).results
            return (column === undefined ? row : row?.[column]) ?? null
          }
        }
        if (name === 'raw') {
          return async () => add(await target.all()).results.map((row) => Object.values(row))
        }
        const value: unknown = Reflect.get(target, name)
        return value
      },
    })
    own.set(counted, statement)
    return counted
  }

  const db = new Proxy(database, {
    get: (target, name) => {
      if (name === 'prepare') return (sql: string) => counting(target.prepare(sql))
      if (name === 'batch') {
        return async (statements: D1PreparedStatement[]) =>
          (await target.batch(statements.map((statement) => own.get(statement) ?? statement))).map(
            add,
          )
      }
      const value: unknown = Reflect.get(target, name)
      return value
    },
  })
  return { cost, db }
}
