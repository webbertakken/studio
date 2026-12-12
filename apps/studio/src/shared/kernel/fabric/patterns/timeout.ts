/** The rejection of `withTimeout`: the work outlasted its limit. */
export class TimeoutError extends Error {
  override readonly name = 'TimeoutError'
}

/**
 * Races `work` against a timer on the runtime's own `setTimeout`, read when called so a test's fake
 * timers drive it. The timer is cleared once the work settles; a late answer is dropped.
 */
const raceTimer = <T, Late>(
  work: Promise<T>,
  timeoutMs: number,
  lapse: (late: PromiseWithResolvers<Late>) => void,
): Promise<T | Late> => {
  const late = Promise.withResolvers<Late>()
  const timer = setTimeout(() => lapse(late), timeoutMs)
  const clear = (): void => clearTimeout(timer)
  void work.then(clear, clear)
  return Promise.race([work, late.promise])
}

/**
 * The work's answer, or a `TimeoutError` reading "`what` timed out after `timeoutMs` ms" once
 * `timeoutMs` pass first. A failing work fails as it did.
 */
export const withTimeout = <T>(work: Promise<T>, timeoutMs: number, what: string): Promise<T> =>
  raceTimer<T, never>(work, timeoutMs, (late) =>
    late.reject(new TimeoutError(`${what} timed out after ${timeoutMs} ms`)),
  )

/**
 * The work's answer, or `onTimeout` once `timeoutMs` pass first: a sentinel (`'timedOut'`), a
 * fallback answer or `undefined` for a wait that is merely bounded. A failing work fails as it did.
 */
export const withTimeoutOr = <T, const Late>(
  work: Promise<T>,
  timeoutMs: number,
  onTimeout: Late,
): Promise<T | Late> => raceTimer<T, Late>(work, timeoutMs, (late) => late.resolve(onTimeout))
