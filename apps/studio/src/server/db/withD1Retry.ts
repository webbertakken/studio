/**
 * Transient-failure retry for Cloudflare D1.
 *
 * D1 — and the Cloudflare edge in front of it — occasionally returns
 * short-lived failures that succeed on an immediate retry:
 *
 *   - `D1_ERROR: internal error; reference = …` (Cloudflare internal)
 *   - `Network connection lost.`
 *   - `storage caused object to be reset because its code was updated`
 *   - `D1 DB storage operation exceeded timeout which caused object to be
 *     reset.` (STUDIO-WORKER-A — a wording the earlier `storage caused object
 *     to be reset` signature missed, so the query never retried)
 *
 * It also refuses every query for some seconds, whoever asks, once the queries of the last ten cost
 * it too much (`D1 DB is overloaded`): that is waited out.
 *
 * Left unhandled these surface as unhandled 500s and flood Sentry
 * (STUDIO-WORKER-1…5). `retryableD1` wraps a `D1Database` binding so every
 * query issued through it — including via drizzle, and from Durable-Object
 * consumers — is retried with jittered backoff before the error propagates.
 *
 * Permanent errors (`no such table`, `SQLITE_ERROR`, constraint violations,
 * syntax errors) are never retried: masking them would only delay a real
 * bug. Sentry is therefore only notified once retries are exhausted.
 */

import { messageOf } from '../../shared/kernel'
import { type RetryPolicy, retryWithBackoff } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'

/**
 * Substrings that identify a retryable, short-lived D1/edge failure. Kept a
 * superset of `apps/api/src/db/isTransientD1Error.ts` so both workers classify
 * the same infrastructure blips, plus the studio-specific `internal error;
 * reference` (STUDIO-WORKER-1/4/5) and Durable-Object reset signatures.
 */
const TRANSIENT_PATTERNS = [
  'internal error',
  'internal server error',
  'network connection lost',
  'connection closed',
  'connection reset',
  'connection was reset',
  'socket hang up',
  'service unavailable',
  'service temporarily unavailable',
  'temporarily unavailable',
  'overloaded',
  'requests queued for too long',
  'too many api requests',
  'storage caused object to be reset',
  'caused object to be reset',
  'storage operation exceeded timeout',
  'reset because its code was updated',
  'please try again',
]

/** What D1 says while it takes no query at all. It ran none of what it refuses, so a write is safe to repeat. */
const OVERLOADED_PATTERNS = ['overloaded', 'requests queued for too long']

/** Substrings that mark a permanent failure — retrying can never help. */
const PERMANENT_PATTERNS = [
  'no such table',
  'no such column',
  'sqlite_error',
  'sqlite_constraint',
  'constraint failed',
  'syntax error',
  'unique constraint',
  'datatype mismatch',
  'not authorized',
]

/** Collect the message of an error and every `cause` in its chain. */
function collectErrorMessages(error: unknown, depth = 0): string[] {
  if (error == null || depth > 8) return []
  if (typeof error === 'string') return [error]
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    return [error.message, ...collectErrorMessages(cause, depth + 1)]
  }
  if (typeof error === 'object' && 'message' in error) {
    return [String(error.message)]
  }
  return []
}

/**
 * True when `error` (or any error in its `cause` chain) is a short-lived
 * D1/edge failure that is safe to retry. Permanent errors short-circuit to
 * `false` even when a transient-looking wrapper sits above them.
 */
export function isTransientD1Error(error: unknown): boolean {
  const messages = collectErrorMessages(error).map((message) => message.toLowerCase())
  if (messages.length === 0) return false
  if (messages.some((message) => PERMANENT_PATTERNS.some((pattern) => message.includes(pattern)))) {
    return false
  }
  return messages.some((message) => TRANSIENT_PATTERNS.some((pattern) => message.includes(pattern)))
}

/** True when D1 takes no query at the moment, whatever it asks. */
function isOverloadedD1Error(error: unknown): boolean {
  return (
    isTransientD1Error(error) &&
    collectErrorMessages(error).some((message) =>
      OVERLOADED_PATTERNS.some((pattern) => message.toLowerCase().includes(pattern)),
    )
  )
}

/** A blip is gone at the next try. */
const BLIP: RetryPolicy = {
  attempts: 3,
  backoff: { baseMs: 25, maxMs: 250, jitter: 'full' },
  retryable: (error) => isTransientD1Error(error) && !isOverloadedD1Error(error),
}

/**
 * An overload lasts: spells of 4 and 6 seconds were seen. The waits add up to between 5.75 and 11.5 s. Much more would
 * outlast whoever waits for the answer: a machine gives its connection up after 20 s without a frame.
 */
const OVERLOAD: RetryPolicy = {
  attempts: 8,
  backoff: { baseMs: 500, maxMs: 2000, jitter: 'half' },
  retryable: isOverloadedD1Error,
}

type D1RetryOptions = {
  /** Observability hook fired before each retry (attempt is 1-based). */
  onRetry?: (error: unknown, attempt: number) => void
  /** Injectable sleep, primarily for deterministic tests. */
  sleep?: (ms: number) => Promise<void>
}

/**
 * Default retry breadcrumb: a `telemetry.transient` routes to Sentry **Logs**
 * (non-alerting), not **Issues**, so intermediate attempts stay quiet and only
 * an exhausted retry (rethrow) becomes an Issue. Mirrors the api's
 * `retryTransientD1Write` and the studio R2 retry policy.
 */
function defaultOnRetry(error: unknown, attempt: number): void {
  const message = messageOf(error)
  telemetry.transient('d1', 'Query failed, retrying', { attempt, message })
}

/**
 * Run `operation`, retrying transient D1 failures with jittered backoff.
 * Rethrows the last error once attempts are exhausted or the failure is
 * permanent, so callers (and Sentry) still see genuine problems.
 */
export function runWithD1Retry<T>(
  operation: () => Promise<T>,
  options: D1RetryOptions = {},
): Promise<T> {
  const tell = options.onRetry ?? defaultOnRetry
  const own: Pick<RetryPolicy, 'onRetry' | 'sleep'> = {
    onRetry: ({ error, attempt }) => tell(error, attempt),
    sleep: options.sleep,
  }
  return retryWithBackoff(() => retryWithBackoff(operation, { ...BLIP, ...own }), {
    ...OVERLOAD,
    ...own,
  })
}

/** Marker exposing the un-proxied statement so `batch()` can pass it natively. */
const RAW_STATEMENT = Symbol('rawD1Statement')

/** Terminal statement methods whose returned promise we retry. */
const STATEMENT_TERMINALS = new Set(['first', 'all', 'run', 'raw'])

function wrapStatement(
  statement: D1PreparedStatement,
  retry: <T>(operation: () => Promise<T>) => Promise<T>,
): D1PreparedStatement {
  return new Proxy(statement, {
    get(target, property) {
      if (property === RAW_STATEMENT) return target
      const value: unknown = Reflect.get(target, property)
      if (typeof value !== 'function') return value
      if (property === 'bind') {
        return (...args: unknown[]) => wrapStatement(target.bind(...args), retry)
      }
      if (typeof property === 'string' && STATEMENT_TERMINALS.has(property)) {
        return (...args: unknown[]) =>
          retry(() => {
            const settled: unknown = Reflect.apply(value, target, args)
            return Promise.resolve(settled)
          })
      }
      return (...args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(value, target, args)
        return result
      }
    },
  })
}

type MaybeWrapped = D1PreparedStatement & { [RAW_STATEMENT]?: D1PreparedStatement }

function unwrapStatement(statement: D1PreparedStatement): D1PreparedStatement {
  return (statement as MaybeWrapped)[RAW_STATEMENT] ?? statement
}

/** The bindings that retry already: a second wrap would multiply the tries of the first. */
const retrying = new WeakSet<D1Database>()

/**
 * Wrap a `D1Database` binding so every query — `prepare().bind().{all,first,
 * run,raw}()`, `batch()` and `exec()` — retries transient failures. The proxy
 * is transparent: drizzle and hand-rolled callers use it exactly like a plain
 * binding, and this is the single place retry lives so routes and DO consumers
 * behave identically.
 */
export function retryableD1(database: D1Database, options: D1RetryOptions = {}): D1Database {
  if (retrying.has(database)) return database
  const retry = <T>(operation: () => Promise<T>): Promise<T> => runWithD1Retry(operation, options)
  const wrapped = new Proxy(database, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property)
      if (typeof value !== 'function') return value
      if (property === 'prepare') {
        return (query: string) => wrapStatement(target.prepare(query), retry)
      }
      if (property === 'batch') {
        return (statements: D1PreparedStatement[]) =>
          retry(() => target.batch(statements.map(unwrapStatement)))
      }
      if (property === 'exec') {
        return (query: string) => retry(() => target.exec(query))
      }
      return (...args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(value, target, args)
        return result
      }
    },
  })
  retrying.add(wrapped)
  return wrapped
}
