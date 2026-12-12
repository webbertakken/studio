import { sleep } from '../../fabric/patterns/sleep'

/**
 * The wait before a retry, doubling each time: `baseMs · 2^retry`, capped at `maxMs`. A `full`
 * jitter draws the wait uniformly from zero to that ceiling (AWS "full jitter"), so callers that
 * failed together spread out; `none` waits the ceiling itself.
 */
export type Backoff = {
  /** The wait before the first retry, in ms. */
  readonly baseMs: number
  /** The longest single wait, in ms; unbounded when omitted. */
  readonly maxMs?: number | undefined
  readonly jitter: 'full' | 'none'
}

export const Backoff = {
  /**
   * The wait before retry `retry` (0 is the first retry). A negative or fractional `retry` reads as
   * the whole retries before it. `random` answers in [0, 1) and is read only for a `full` jitter.
   */
  delayMs: (backoff: Backoff, retry: number, random: () => number = Math.random): number => {
    const doublings = Math.max(0, Math.floor(retry))
    const ceiling = Math.min(backoff.maxMs ?? Infinity, backoff.baseMs * 2 ** doublings)
    return backoff.jitter === 'full' ? ceiling * random() : ceiling
  },
} as const

/** What `retryWithBackoff` tells before each wait. */
export type RetryNotice = {
  readonly error: unknown
  /** The attempt that failed, from 1. */
  readonly attempt: number
  readonly attempts: number
  readonly delayMs: number
}

export type RetryPolicy = {
  /** Attempts in all, the first included; at least one is always made. */
  readonly attempts: number
  readonly backoff: Backoff
  /** Whether a failure may be retried; one that may not rethrows at once. Every failure may. */
  readonly retryable?: ((error: unknown) => boolean) | undefined
  /** Told before each wait, for a breadcrumb; the final failure is the caller's to report. */
  readonly onRetry?: ((notice: RetryNotice) => void) | undefined
  /** The wait; `sleep` unless a test injects its own. */
  readonly sleep?: ((milliseconds: number) => Promise<unknown>) | undefined
  /** The jitter's source; `Math.random` unless a test pins it. */
  readonly random?: (() => number) | undefined
}

/**
 * Runs `operation`, retrying a retryable failure after a backoff until `attempts` are spent, and
 * answers its first success. The last failure, or the first that may not be retried, rethrows as it
 * was, so the caller decides its severity.
 */
export const retryWithBackoff = async <T>(
  operation: () => Promise<T>,
  policy: RetryPolicy,
): Promise<T> => {
  const attempts = Math.max(1, Math.floor(policy.attempts))
  const wait = policy.sleep ?? sleep
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      const retryable = policy.retryable?.(error) ?? true
      if (attempt >= attempts || !retryable) throw error
      const delayMs = Backoff.delayMs(policy.backoff, attempt - 1, policy.random)
      policy.onRetry?.({ error, attempt, attempts, delayMs })
      await wait(delayMs)
    }
  }
}
