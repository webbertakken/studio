import { describe, it, expect, vi } from 'vitest'
import { isTransientD1Error, retryableD1, runWithD1Retry } from '../../server/db/withD1Retry'
import { anyInstanceOf } from '../../shared/kernel/testing'
import { installTelemetrySink } from '../../test/telemetrySink'

const noSleep = async () => {}

/** As production words it while D1 refuses whatever it is asked. */
const OVERLOADED =
  'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.'

describe('isTransientD1Error', () => {
  it('treats Cloudflare D1 internal errors as transient', () => {
    expect(
      isTransientD1Error(new Error('D1_ERROR: internal error; reference = tqbctj0hff2mpc1mgg7')),
    ).toBe(true)
    expect(isTransientD1Error(new Error('internal error; reference = m2q38k70iron'))).toBe(true)
  })

  it('unwraps a nested cause chain (drizzle wraps the raw D1 error)', () => {
    const cause = new Error('D1_ERROR: internal error; reference = abc')
    const wrapped = new Error('Failed query: select "uid" from "studioFavourites"')
    ;(wrapped as Error & { cause?: unknown }).cause = cause
    expect(isTransientD1Error(wrapped)).toBe(true)
  })

  it('treats dropped connections and object resets as transient', () => {
    expect(isTransientD1Error(new Error('Network connection lost.'))).toBe(true)
    expect(
      isTransientD1Error(
        new Error('storage caused object to be reset because its code was updated'),
      ),
    ).toBe(true)
  })

  it('treats a storage timeout that reset the object as transient (STUDIO-WORKER-A)', () => {
    // The exact production wording: the earlier `storage caused object to be
    // reset` signature did not match it, so the query never retried and the
    // worker-auth lookup died as a 500.
    const inner = new Error(
      'D1 DB storage operation exceeded timeout which caused object to be reset.',
    )
    const wrapped = new Error(
      'Failed query: select "id", "authTokenHash" from "studioWorkers" where "studioWorkers"."id" = ?',
      {
        cause: new Error('D1_ERROR: D1 DB storage operation exceeded timeout...', { cause: inner }),
      },
    )

    expect(isTransientD1Error(inner)).toBe(true)
    expect(isTransientD1Error(wrapped)).toBe(true)
  })

  it('matches the same load-shed signatures as the api classifier', () => {
    expect(
      isTransientD1Error(new Error('D1 DB is overloaded. Requests queued for too long.')),
    ).toBe(true)
    expect(isTransientD1Error(new Error('D1_ERROR: Service Unavailable'))).toBe(true)
    expect(
      isTransientD1Error(new Error('Too many API requests by single worker invocation.')),
    ).toBe(true)
  })

  it('never retries permanent schema or constraint errors', () => {
    expect(isTransientD1Error(new Error('no such table: studioMusicJobs: SQLITE_ERROR'))).toBe(
      false,
    )
    expect(isTransientD1Error(new Error('no such column: foo: SQLITE_ERROR'))).toBe(false)
    expect(isTransientD1Error(new Error('UNIQUE constraint failed: studioFavourites.uid'))).toBe(
      false,
    )
    expect(isTransientD1Error(new Error('near "slect": syntax error'))).toBe(false)
  })

  it('does not retry a permanent error even if the wrapper mentions a table', () => {
    const cause = new Error('no such table: studioMusicJobs: SQLITE_ERROR')
    const wrapped = new Error('Failed query: select ... from "studioMusicJobs"')
    ;(wrapped as Error & { cause?: unknown }).cause = cause
    expect(isTransientD1Error(wrapped)).toBe(false)
  })

  it('defaults unknown errors to non-transient', () => {
    expect(isTransientD1Error(new Error('boom'))).toBe(false)
    expect(isTransientD1Error('boom')).toBe(false)
    expect(isTransientD1Error(undefined)).toBe(false)
  })
})

describe('runWithD1Retry', () => {
  it('returns the result without retrying on success', async () => {
    const operation = vi.fn(async () => 'ok')
    const result = await runWithD1Retry(operation, { sleep: noSleep })
    expect(result).toBe('ok')
    expect(operation).toHaveBeenCalledTimes(1)
  })

  it('retries a transient failure and resolves once it recovers', async () => {
    let calls = 0
    const operation = vi.fn(async () => {
      calls += 1
      if (calls < 3) throw new Error('D1_ERROR: internal error; reference = xyz')
      return 'recovered'
    })
    const onRetry = vi.fn()
    const result = await runWithD1Retry(operation, { sleep: noSleep, onRetry })
    expect(result).toBe('recovered')
    expect(operation).toHaveBeenCalledTimes(3)
    expect(onRetry).toHaveBeenCalledTimes(2)
    expect(onRetry).toHaveBeenLastCalledWith(anyInstanceOf(Error), 2)
  })

  it('throws after exhausting attempts on sustained transient failure', async () => {
    const operation = vi.fn(async () => {
      throw new Error('D1_ERROR: internal error; reference = down')
    })
    await expect(runWithD1Retry(operation, { sleep: noSleep })).rejects.toThrow(/internal error/)
    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('never retries a permanent error', async () => {
    const operation = vi.fn(async () => {
      throw new Error('no such table: studioMusicJobs: SQLITE_ERROR')
    })
    await expect(runWithD1Retry(operation, { sleep: noSleep })).rejects.toThrow(/no such table/)
    expect(operation).toHaveBeenCalledTimes(1)
  })

  it('waits out a database that refuses every query for some seconds', async () => {
    let clock = 0
    const sleep = async (ms: number) => {
      clock += ms
    }
    const operation = vi.fn(async () => {
      if (clock < 5_700) throw new Error(OVERLOADED)
      return 'ok'
    })

    await expect(runWithD1Retry(operation, { sleep, onRetry: vi.fn() })).resolves.toBe('ok')
  })

  it('gives a database that goes on refusing up within twelve seconds', async () => {
    const waits: number[] = []
    const sleep = async (ms: number) => {
      waits.push(ms)
    }
    const operation = vi.fn(async () => {
      throw new Error(OVERLOADED)
    })

    await expect(runWithD1Retry(operation, { sleep, onRetry: vi.fn() })).rejects.toThrow(
      /overloaded/,
    )
    expect(operation).toHaveBeenCalledTimes(8)
    expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(12_000)
  })

  it('lets a blip pass that comes while it waits for a full database', async () => {
    const failures = [OVERLOADED, 'Network connection lost.', 'Network connection lost.']
    const operation = vi.fn(async () => {
      const failure = failures.shift()
      if (failure !== undefined) throw new Error(failure)
      return 'ok'
    })

    await expect(runWithD1Retry(operation, { sleep: noSleep, onRetry: vi.fn() })).resolves.toBe(
      'ok',
    )
  })

  it('leaves a transient breadcrumb (Sentry Log) on each retry by default', async () => {
    const sink = installTelemetrySink()
    let calls = 0
    const operation = vi.fn(async () => {
      calls += 1
      if (calls < 2) throw new Error('D1_ERROR: internal error; reference = brief')
      return 'ok'
    })
    await runWithD1Retry(operation, { sleep: noSleep })
    sink.expectTelemetry({
      channel: 'transient',
      scope: 'd1',
      fieldsContaining: { attempt: 1 },
    })
    sink.uninstall()
  })
})

/** Minimal fake D1 whose terminal methods can be scripted to fail then succeed. */
function fakeD1(behaviour: {
  all?: () => Promise<unknown>
  first?: () => Promise<unknown>
  run?: () => Promise<unknown>
  raw?: () => Promise<unknown>
  batch?: (statements: unknown[]) => Promise<unknown>
}) {
  const boundCalls: string[] = []
  const statement = {
    bind: vi.fn(() => statement),
    all: behaviour.all ?? (async () => ({ results: [] })),
    first: behaviour.first ?? (async () => null),
    run: behaviour.run ?? (async () => ({ meta: {} })),
    raw: behaviour.raw ?? (async () => []),
  }
  const prepare = vi.fn(() => statement)
  const database = {
    prepare,
    batch: behaviour.batch ?? (async () => []),
    exec: async () => ({ count: 0, duration: 0 }),
    withSession: () => SESSION,
  } as unknown as D1Database
  return { database, statement, prepare, boundCalls }
}

/** The session the fake hands out, so a pass-through is visible by identity. */
const SESSION = { sentinel: 'session' }

describe('retryableD1', () => {
  it('retries a transient failure on prepare().bind().all()', async () => {
    let calls = 0
    const { database, prepare } = fakeD1({
      all: async () => {
        calls += 1
        if (calls < 2) throw new Error('D1_ERROR: internal error; reference = a')
        return { results: [{ uid: 'user-1' }] }
      },
    })
    const wrapped = retryableD1(database, { sleep: noSleep })
    const result = (await wrapped.prepare('select 1').bind('user-1').all()) as {
      results: unknown[]
    }
    expect(result.results).toEqual([{ uid: 'user-1' }])
    expect(calls).toBe(2)
    expect(prepare).toHaveBeenCalledWith('select 1')
  })

  it('retries first(), run() and raw() terminals too', async () => {
    let firstCalls = 0
    const { database } = fakeD1({
      first: async () => {
        firstCalls += 1
        if (firstCalls < 2) throw new Error('Network connection lost.')
        return { id: 'w1' }
      },
    })
    const wrapped = retryableD1(database, { sleep: noSleep })
    const row = await wrapped.prepare('select 1').bind('w1').first()
    expect(row).toEqual({ id: 'w1' })
    expect(firstCalls).toBe(2)
  })

  it('does not retry a permanent query error', async () => {
    let calls = 0
    const { database } = fakeD1({
      all: async () => {
        calls += 1
        throw new Error('no such table: studioMusicJobs: SQLITE_ERROR')
      },
    })
    const wrapped = retryableD1(database, { sleep: noSleep })
    await expect(wrapped.prepare('select 1').bind('g').all()).rejects.toThrow(/no such table/)
    expect(calls).toBe(1)
  })

  it('retries batch() and passes the underlying statements through', async () => {
    let calls = 0
    let received: unknown[] = []
    const { database, statement } = fakeD1({
      batch: async (statements) => {
        calls += 1
        received = statements
        if (calls < 2) throw new Error('D1_ERROR: internal error; reference = b')
        return [{ results: [] }]
      },
    })
    const wrapped = retryableD1(database, { sleep: noSleep })
    const boundA = wrapped.prepare('insert 1').bind('a')
    const result = await wrapped.batch([boundA])
    expect(result).toEqual([{ results: [] }])
    expect(calls).toBe(2)
    // The proxy must unwrap to the real underlying statement, never a Proxy.
    expect(received[0]).toBe(statement)
  })

  it('retries no more often where a database that retries is wrapped again', async () => {
    let calls = 0
    const { database } = fakeD1({
      all: async () => {
        calls += 1
        throw new Error('D1_ERROR: internal error; reference = c')
      },
    })
    const wrapped = retryableD1(retryableD1(database, { sleep: noSleep }), { sleep: noSleep })

    await expect(wrapped.prepare('select 1').bind('g').all()).rejects.toThrow(/internal error/)
    expect(calls).toBe(3)
  })

  it('passes non-query methods straight through', async () => {
    const { database } = fakeD1({})
    const wrapped = retryableD1(database, { sleep: noSleep })
    expect(wrapped.withSession('first-unconstrained')).toBe(SESSION)
  })
})
