/**
 * Detect transient R2 errors so callers can retry them instead of failing the
 * request (STUDIO-WORKER-6/7/8/9).
 *
 * R2 enforces per-object concurrency limits and occasionally sheds load with
 * internal errors. Both are operational blips that no application change can
 * fix and that succeed on retry, so they should be backed off rather than
 * surfaced as Sentry **Issues**:
 *
 *   10001 — "We encountered an internal error. Please try again."
 *   10058 — "Reduce your rate of simultaneous reads on the same object." /
 *           "Reduce your concurrent request rate for the same object."
 *
 * The numeric code is the stable signal (the human-readable prefix varies by
 * verb: `get:` / `put:`), so we match on `(<code>)`. We also walk the
 * `Error.cause` chain so the heuristic is robust to whichever layer wraps the
 * error first. Mirrors the severity-split policy of
 * `apps/api/src/db/isTransientD1Error.ts`.
 */

/** R2 error codes that are safe to retry (transient, non-actionable). */
const TRANSIENT_R2_ERROR_CODES: ReadonlyArray<number> = [10001, 10058]

/** Max depth of `Error.cause` traversal — guards against pathological cycles. */
const MAX_CAUSE_DEPTH = 8

export function isTransientR2Error(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) return false
    const { message } = current
    if (TRANSIENT_R2_ERROR_CODES.some((code) => messageHasCode(message, code))) {
      return true
    }
    const next = (current as { cause?: unknown }).cause
    if (next === undefined || next === current) return false
    current = next
  }
  return false
}

const messageHasCode = (message: string, code: number): boolean => message.includes(`(${code})`)
