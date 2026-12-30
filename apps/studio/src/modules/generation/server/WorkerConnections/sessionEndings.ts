/**
 * Ends sessions: the job a departing one held goes back on the queue, its last heartbeat onto the
 * row, and it leaves the store. Its worker may be back on a new socket before those writes land, so
 * a `hello` waits for them here (worker-pool.md, "A job in flight across a reconnect").
 */
import { telemetry } from '../../../../shared/telemetry'
import type { CurrentJob, SessionRecord, SessionStore } from './sessionStore'

export type SessionEnd = {
  readonly reason: string
  /** The worker went away without a word: its program ended, its computer or its network. */
  readonly isLost: boolean
}

type SessionEndingsOptions = {
  readonly store: () => SessionStore
  readonly releaseHeldJob: (session: SessionRecord, how: SessionEnd) => Promise<void>
  readonly persistLastSeen: (workerId: string, heartbeatAt: number) => Promise<void>
}

export class SessionEndings {
  private readonly options: SessionEndingsOptions
  private readonly pending = new Map<string, Promise<void>>()

  constructor(options: SessionEndingsOptions) {
    this.options = options
  }

  /** End `session`; a newer session of the same worker stays. */
  async end(session: SessionRecord, how: SessionEnd): Promise<void> {
    const { workerId } = session
    const ending = this.write(session, how)
    this.pending.set(workerId, ending)
    try {
      await ending
    } finally {
      if (this.pending.get(workerId) === ending) this.pending.delete(workerId)
    }
    const store = this.options.store()
    if (store.get(workerId)?.ws === session.ws) store.remove(workerId)
  }

  /**
   * End `session`, whose socket closed while D1 answered its hello. The claim that was given back to
   * it goes back on the queue, unless the worker is here again: its new session names the job, or
   * settles the claim as stale.
   */
  async endCutShort(session: SessionRecord, givenBack: CurrentJob | null): Promise<void> {
    const { workerId } = session
    const isBack = this.options.store().get(workerId) !== undefined
    const detail = { workerId, jobId: givenBack?.jobId ?? null, isBack }
    telemetry.trace('workerConnections', 'worker gone before its welcome', detail)
    if (isBack) return
    await this.end(
      { ...session, currentJob: givenBack },
      { reason: 'worker disconnected', isLost: true },
    )
  }

  /** Wait until `workerId`'s previous session is written off; its failure is `end`'s own to raise. */
  async written(workerId: string): Promise<void> {
    await Promise.allSettled([this.pending.get(workerId)])
  }

  private async write(session: SessionRecord, how: SessionEnd): Promise<void> {
    await this.options.releaseHeldJob(session, how)
    // One that never said hello wrote nothing.
    if (!session.authenticated) return
    await this.options.persistLastSeen(session.workerId, session.lastHeartbeatAt)
  }
}
