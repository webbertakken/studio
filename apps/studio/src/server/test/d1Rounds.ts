/**
 * Test helper: a test database that counts its rounds, the D1 round trips a request waits on one
 * after another. Statements started while another is in flight share its round, as statements a
 * route runs together with `Promise.all` do. Tests only.
 */

import type { TestDatabase } from './testD1'

type Statement = ReturnType<TestDatabase['prepare']>

export type CountedDatabase = {
  readonly database: TestDatabase
  /** The rounds since the last `reset`. */
  readonly rounds: () => number
  readonly reset: () => void
}

export const countingRounds = (inner: TestDatabase): CountedDatabase => {
  let pending = 0
  let rounds = 0
  const track = <T>(work: () => Promise<T>): Promise<T> => {
    if (pending === 0) rounds += 1
    pending += 1
    return work().finally(() => {
      pending -= 1
    })
  }
  const unwrapped = new WeakMap<object, Statement>()
  const wrap = (statement: Statement): Statement => {
    const counted = {
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      first: (...args: Parameters<Statement['first']>) => track(() => statement.first(...args)),
      all: () => track(() => statement.all()),
      raw: () => track(() => statement.raw()),
      run: () => track(() => statement.run()),
    } as unknown as Statement
    unwrapped.set(counted, statement)
    return counted
  }
  const database = {
    prepare: (query: string) => wrap(inner.prepare(query)),
    batch: (statements: ReadonlyArray<Statement>) =>
      track(() => inner.batch(statements.map((each) => unwrapped.get(each) ?? each))),
  } as unknown as TestDatabase
  return {
    database,
    rounds: () => rounds,
    reset: () => {
      rounds = 0
    },
  }
}
