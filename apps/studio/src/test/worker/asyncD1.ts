/**
 * The D1 of a test, asked in one message a statement. Miniflare's own binding stops the whole thread at every `prepare`
 * and every `bind`, as it asks workerd for each of them and waits; here both stay in the test, and only what is run goes
 * to the same D1. Tests only.
 */

type Mode = 'all' | 'run' | 'raw' | 'first' | 'batch' | 'exec'
type Told = { readonly sql: string; readonly values: readonly unknown[] }
type Asked = {
  readonly mode: Mode
  readonly statements: readonly Told[]
  readonly option?: unknown
}

/** The Worker beside the D1: it does with the real binding what the test's own does here. */
export const D1_WORKER = `
const bound = (env, { sql, values }) => env.STUDIO_DB.prepare(sql).bind(...values)
const run = async (env, { mode, statements, option }) => {
  const [first] = statements
  switch (mode) {
    case 'batch': return env.STUDIO_DB.batch(statements.map((one) => bound(env, one)))
    case 'exec': return env.STUDIO_DB.exec(first.sql)
    case 'raw': return bound(env, first).raw(option)
    case 'first': return option === undefined ? bound(env, first).first() : bound(env, first).first(option)
    default: return bound(env, first)[mode]()
  }
}
export default {
  fetch: async (request, env) => {
    try {
      return Response.json({ value: await run(env, await request.json()) })
    } catch (error) {
      return Response.json({ message: error.message, cause: error.cause?.message })
    }
  },
}
`

type Answer = { readonly value: unknown } | { readonly message: string; readonly cause?: string }

/** JSON knows fewer values than D1: what it would lose or bend is refused, as D1 refuses what it cannot store. */
const sendable = (value: unknown): unknown => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`D1_TYPE_ERROR: Type '${typeof value}' not supported`)
}

export const asyncD1 = (
  fetchWorker: (body: string) => Promise<{ json: () => Promise<unknown> }>,
) => {
  const told = new WeakMap<object, Told>()
  const ask = async (asked: Asked): Promise<unknown> => {
    const answer = (await (await fetchWorker(JSON.stringify(asked))).json()) as Answer
    if ('value' in answer) return answer.value
    throw new Error(answer.message, { cause: new Error(answer.cause ?? answer.message) })
  }
  const statement = (sql: string, values: readonly unknown[]): D1PreparedStatement => {
    const own = { sql, values }
    const one = (mode: Mode, option?: unknown) => ask({ mode, statements: [own], option })
    const made = {
      bind: (...next: readonly unknown[]) => statement(sql, next.map(sendable)),
      all: () => one('all'),
      run: () => one('run'),
      raw: (option?: unknown) => one('raw', option),
      first: (column?: string) => one('first', column),
    } as unknown as D1PreparedStatement
    told.set(made, own)
    return made
  }
  return {
    prepare: (sql: string) => statement(sql, []),
    exec: (sql: string) => ask({ mode: 'exec', statements: [{ sql, values: [] }] }),
    batch: (statements: readonly object[]) =>
      ask({
        mode: 'batch',
        statements: statements.map((one) => {
          const own = told.get(one)
          if (own === undefined) throw new Error('a batch takes only statements of its own D1')
          return own
        }),
      }),
  } as unknown as D1Database
}
