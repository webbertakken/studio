import { WARM_UP_GAME_ID } from '../../../shared/brainstorm/limits'
/**
 * What becomes of a job whose attempt failed (generation-queue.md, "Trying again"): tried again at once, tried again
 * later, or failed for good. `attempts` counts on through the waits, so it alone says how far along a job is.
 */
import { BENCH_JOB_GAME_ID } from '../../../shared/types/bench'
import { VERIFICATION_GAME_ID } from './verification/liveCheck'

const MINUTE_MS = 60_000

/**
 * How long a job waits each time it ran out of attempts in a row: a machine that restarts or updates, one that is
 * mended the same hour, one that is mended the same day. Safe range 1 minute to a day each.
 */
export const RETRY_WAITS_MS = [10 * MINUTE_MS, 60 * MINUTE_MS, 6 * 60 * MINUTE_MS] as const

/** Jobs that measure or warm a machine: a later try answers a question nobody asks any more. */
const NEVER_LATER: ReadonlySet<string> = new Set([
  WARM_UP_GAME_ID,
  VERIFICATION_GAME_ID,
  BENCH_JOB_GAME_ID,
])

type FailedAttempt = {
  readonly gameId: string
  readonly previousAttempts: number
  /** Attempts in a row before a job waits. */
  readonly maxAttempts: number
  readonly retryable: boolean
  readonly now: number
}

type NextTry = {
  readonly status: 'queued' | 'failed'
  readonly attempts: number
  /** No machine is offered the job before this time; null for at once, or never. */
  readonly retryAt: string | null
}

export const nextTry = ({
  gameId,
  previousAttempts,
  maxAttempts,
  retryable,
  now,
}: FailedAttempt): NextTry => {
  const attempts = previousAttempts + 1
  if (!retryable) return { status: 'failed', attempts, retryAt: null }
  if (attempts % maxAttempts !== 0) return { status: 'queued', attempts, retryAt: null }
  const wait = NEVER_LATER.has(gameId) ? undefined : RETRY_WAITS_MS[attempts / maxAttempts - 1]
  if (wait === undefined) return { status: 'failed', attempts, retryAt: null }
  return { status: 'queued', attempts, retryAt: new Date(now + wait).toISOString() }
}
