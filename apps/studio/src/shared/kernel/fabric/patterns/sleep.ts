/**
 * A promise that settles after `milliseconds`, on the runtime's own `setTimeout` (browser, Worker
 * or Node). It reads `setTimeout` when called, so a test's fake timers drive it; `sleep(0)` yields
 * one macrotask, letting queued timers and I/O callbacks run first.
 */
export const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })
