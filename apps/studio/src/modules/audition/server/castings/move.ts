import type { Kept } from './castingStore'

/** What one step does: what it writes, and then what it has the queue do. */
export type Move = Kept & {
  /** There is more to do at once: nothing has to happen first. */
  readonly isMore: boolean
  /** Jobs the casting gives up. */
  readonly cancel?: readonly string[]
  /** Jobs whose results it has taken over: nobody needs them any more. */
  readonly takenOver?: readonly string[]
  /** Queues what the written casting says is out. After the write: a step that dies in between leaves no stray job. */
  readonly queue?: () => Promise<void>
  /** The jobs `queue` brings. */
  readonly queued?: readonly string[]
}
