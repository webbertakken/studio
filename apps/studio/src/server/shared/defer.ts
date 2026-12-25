import type { Context } from 'hono'

/**
 * Lets work go on after the answer: `executionCtx.waitUntil` where the runtime has it, and on its own where a test
 * calls the app without one.
 */
export function defer<T>(c: Context, promise: Promise<T>): void {
  try {
    c.executionCtx.waitUntil(promise)
  } catch {
    void promise
  }
}
