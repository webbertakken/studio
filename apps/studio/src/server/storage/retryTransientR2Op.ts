/**
 * Retry a transient R2 operation with exponential backoff + full jitter
 * (STUDIO-WORKER-6/7/8/9).
 *
 * R2 rejects reads/writes that exceed a single object's concurrency budget
 * (`10058`) and occasionally sheds load with an internal error (`10001`). Both
 * are transient — the same call succeeds moments later — so we back off and
 * retry rather than surface the failure. Wrapping the R2 primitives (`get`,
 * `put`, `list`) here means every asset read/write in the studio worker
 * inherits the policy without each call site re-implementing it.
 *
 * Only errors classified transient by {@link isTransientR2Error} are retried;
 * actionable errors (object too large, malformed key, auth) rethrow
 * immediately so they still surface as Sentry **Issues**. Each retry logs a
 * `telemetry.transient` breadcrumb to Sentry **Logs** (cheap, non-alerting); once the
 * attempts are exhausted the final error rethrows so the caller/route owns the
 * severity decision.
 *
 * The loop and its full-jitter backoff are `retryWithBackoff` from `@shared/domain`.
 */

import { messageOf } from '../../shared/kernel'
import { retryWithBackoff } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'
import { isTransientR2Error } from './isTransientR2Error'

type R2RetryPolicy = {
  /** Total attempts including the first. Default 5. */
  maxAttempts?: number
  /** Backoff for the first retry, doubled each subsequent attempt. Default 50ms. */
  baseDelayMs?: number
  /** Upper bound on any single backoff. Default 2000ms. */
  maxDelayMs?: number
  /** Injectable sleep (tests pass a no-op). Default real `setTimeout`. */
  sleep?: (ms: number) => Promise<void>
  /** Injectable jitter source (tests pin it). Default `Math.random`. */
  random?: () => number
  /** Human-readable operation label for the retry breadcrumb. Default 'op'. */
  label?: string
}

const DEFAULT_MAX_ATTEMPTS = 5
const DEFAULT_BASE_DELAY_MS = 50
const DEFAULT_MAX_DELAY_MS = 2000

export function retryTransientR2Op<T>(
  operation: () => Promise<T>,
  policy: R2RetryPolicy = {},
): Promise<T> {
  const label = policy.label ?? 'op'
  return retryWithBackoff(operation, {
    attempts: policy.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    backoff: {
      baseMs: policy.baseDelayMs ?? DEFAULT_BASE_DELAY_MS,
      maxMs: policy.maxDelayMs ?? DEFAULT_MAX_DELAY_MS,
      jitter: 'full',
    },
    retryable: isTransientR2Error,
    onRetry: ({ error, attempt, attempts, delayMs }) => {
      telemetry.transient('r2', `${label} failed, retrying`, {
        attempt,
        maxAttempts: attempts,
        backoffMs: Math.round(delayMs),
        message: messageOf(error),
      })
    },
    sleep: policy.sleep,
    random: policy.random,
  })
}
