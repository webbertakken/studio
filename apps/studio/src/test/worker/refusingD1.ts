/**
 * A D1 that refuses whatever it is asked while `isFull` says so, in production's own words, and else answers as `real`
 * does. Tests only.
 */
export const refusingD1 = (real: D1Database, isFull: () => boolean): D1Database => {
  const behind = new WeakMap<object, D1PreparedStatement>()

  const refuse = (): void => {
    if (isFull())
      throw new Error(
        'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.',
      )
  }

  const statementOf = (statement: D1PreparedStatement): D1PreparedStatement => {
    const refusing = {
      bind: (...values: unknown[]) => statementOf(statement.bind(...values)),
      all: async () => {
        refuse()
        return statement.all()
      },
      first: async () => {
        refuse()
        return statement.first()
      },
      run: async () => {
        refuse()
        return statement.run()
      },
      raw: async () => {
        refuse()
        return statement.raw()
      },
    } as unknown as D1PreparedStatement
    behind.set(refusing, statement)
    return refusing
  }

  return {
    prepare: (sql: string) => statementOf(real.prepare(sql)),
    batch: async (statements: D1PreparedStatement[]) => {
      refuse()
      return real.batch(statements.map((statement) => behind.get(statement) ?? statement))
    },
  } as unknown as D1Database
}
