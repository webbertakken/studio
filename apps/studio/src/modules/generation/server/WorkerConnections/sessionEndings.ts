/**
 * Ends sessions: the job a departing one held goes back on the queue, its last heartbeat onto the
 * row, and it leaves the store. Its worker may be back on a new socket before those writes land, so
 * a `hello` waits for them here (worker-pool.md, "A job in flight across a reconnect").
 */
import type { SessionRecord, SessionStore } from './sessionStore'

type SessionEndingsOptions = {
  readonly store: () => SessionStore
  readonly releaseHeldJob: (session: SessionRecord, reason: string) => Promise<void>
  readonly persistLastSeen: (workerId: string, heartbeatAt: number) => Promise<void>
}

export class SessionEndings {
  private readonly options: SessionEndingsOptions
  private readonly pending = new Map<string, Promise<void>>()

  constructor(options: SessionEndingsOptions) {
    this.options = options
  }

  /** End `session`; a newer session of the same worker stays. */
  async end(session: SessionRecord, reason: string): Promise<void> {
    const { workerId } = session
    const ending = this.write(session, reason)
    this.pending.set(workerId, ending)
    try {
      await ending
    } finally {
      if (this.pending.get(workerId) === ending) this.pending.delete(workerId)
    }
    const store = this.options.store()
    if (store.get(workerId)?.ws === session.ws) store.remove(workerId)
  }

  /** Wait until `workerId`'s previous session is written off; its failure is `end`'s own to raise. */
  async written(workerId: string): Promise<void> {
    await Promise.allSettled([this.pending.get(workerId)])
  }

  private async write(session: SessionRecord, reason: string): Promise<void> {
    await this.options.releaseHeldJob(session, reason)
    // One that never said hello wrote nothing.
    if (!session.authenticated) return
    await this.options.persistLastSeen(session.workerId, session.lastHeartbeatAt)
  }
}
