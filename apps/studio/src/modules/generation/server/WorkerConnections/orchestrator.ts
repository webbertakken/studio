/**
 * Orchestrator for the WorkerConnections Durable Object.
 *
 * Owns the in-memory session map, dispatches inbound frames, runs the
 * atomic CAS for offers, and pushes offers when D1 state changes.
 *
 * Everything that touches D1 goes through `WorkerConnectionsRepository`
 * so the orchestrator can be exercised without a runtime.
 */

import type {
  WorkerCapabilities,
  WorkerErrorCode,
  WorkerRejectCode,
  WsCloseCode,
} from '../../../../shared'
import { closeCodeForError } from '../../../../shared'
import { sha256Hex } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { WORKER_ACCEPTED_FRAMES } from '../../../../shared/types/workerWs'
import type { GraphicsEnv } from '../types'
import { constantTimeEqual } from '../workerAuth'
import { STALE_CLAIM_GRACE_MS, type QueuedJob } from './candidateSelection'
import type { CompletedJob } from './doMessages'
import { JobDispatch } from './jobDispatch'
import { keepToldLentRuns } from './lentRunsTold'
import {
  heartbeatFingerprint,
  heartbeatNeedsPersist,
  STALE_AFTER_MS,
  workerLiveStatus,
  type LiveWorker,
} from './liveness'
import { ModelRefusals } from './modelRefusals'
import { ModelStay } from './modelStay'
import { parseInbound, type ParseFailure } from './parseInbound'
import { isTransientReject } from './rejects'
import { RememberedRefusals } from './rememberedRefusals'
import { MAX_ATTEMPTS_DEFAULT, type WorkerConnectionsRepository } from './repository'
import { SessionEndings } from './sessionEndings'
import type { SessionStore } from './sessionStore'
import { emptyCapabilities, rebuildSessions, type SessionRecord } from './sessionStore'
import { keepJobStage } from './stageProgress'
import { SweepAlarm, sweepDeadline } from './sweepAlarm'
import { welcomeContributionOf } from './welcomeContribution'
import { broadcastToClients, CLIENT_WS_TAG, sendEvent, sendFrame } from './workerTransport'

const STALE_HEARTBEAT_MS_DEFAULT = STALE_AFTER_MS

type OrchestratorOptions = {
  state: DurableObjectState
  env: GraphicsEnv
  repository: WorkerConnectionsRepository
  clock?: () => number
  staleHeartbeatMs?: number
  maxAttempts?: number
  /** Told of each job that a worker answered in JSON, or failed; what it does goes on by itself. */
  jobEnded?: (jobId: string) => void
  /** Where workers should connect (the studio's origin); announced in every welcome. */
  canonicalUrl?: string
}

export class WorkerConnectionsOrchestrator {
  private readonly state: DurableObjectState
  private readonly repo: WorkerConnectionsRepository
  private readonly clock: () => number
  private readonly staleHeartbeatMs: number
  private readonly maxAttempts: number
  private readonly canonicalUrl: string | undefined
  private readonly jobEnded: (jobId: string) => void
  private store: SessionStore | null = null
  private readonly sweepAlarm: SweepAlarm
  private readonly dispatch: JobDispatch
  private readonly endings: SessionEndings

  constructor(options: OrchestratorOptions) {
    this.state = options.state
    this.repo = options.repository
    this.clock = options.clock ?? Date.now
    this.staleHeartbeatMs = options.staleHeartbeatMs ?? STALE_HEARTBEAT_MS_DEFAULT
    this.maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS_DEFAULT
    this.canonicalUrl = options.canonicalUrl
    this.jobEnded = options.jobEnded ?? (() => undefined)
    this.sweepAlarm = new SweepAlarm(this.state.storage)
    this.dispatch = new JobDispatch({
      state: this.state,
      repository: this.repo,
      clock: this.clock,
      maxAttempts: this.maxAttempts,
      store: () => this.getStore(),
    })
    this.endings = new SessionEndings({
      store: () => this.getStore(),
      releaseHeldJob: (session, how) => this.dispatch.releaseHeldJob(session, how),
      persistLastSeen: (workerId, at) => this.repo.persistLastSeen(workerId, at),
    })
  }

  /**
   * Accept a freshly-upgraded WebSocket and register an empty
   * (unauthenticated) session.  Called from `handleFetch` in
   * production; tests call it directly with a fake socket.
   */
  /**
   * Accept a browser UI socket. These are write-only from the DO's
   * perspective: they only ever receive `StudioRealtimeEvent` frames.
   * Tagged `client` so broadcasts can target them and the worker
   * session rebuild can ignore them.
   */
  async connectClient(ws: WebSocket): Promise<void> {
    this.state.acceptWebSocket(ws, [CLIENT_WS_TAG])
    sendEvent(ws, { type: 'hello', serverTime: new Date(this.clock()).toISOString() })
  }

  async connect(ws: WebSocket, workerId: string): Promise<void> {
    this.state.acceptWebSocket(ws)
    const store = this.getStore()
    const previous = store.get(workerId)
    if (previous && previous.ws !== ws) {
      previous.ws.close(closeCodeForError.duplicate_worker, 'replaced by new connection')
      store.remove(workerId)
    }
    const now = this.clock()
    store.upsert({
      workerId,
      ws,
      capabilities: emptyCapabilities(workerId),
      currentJob: null,
      connectedAt: now,
      lastHeartbeatAt: now,
      authenticated: false,
      // The hold is read back from the studio when the worker says hello.
      paused: false,
    })
    // A socket that never says hello is swept like a silent worker.
    await this.armSweep()
  }

  /** Class-level handler for hibernatable WebSocket messages. */
  async handleWebSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const parsed = parseInbound(message)
    if (!parsed.ok) {
      this.emitProtocolFailure(ws, parsed)
      return
    }
    const frame = parsed.frame

    if (frame.type === 'hello') {
      await this.onHello(ws, frame.authToken, frame.capabilities, frame.currentJobId ?? null)
      return
    }

    const session = this.getStore().findByWs(ws)
    if (!session || !session.authenticated) {
      this.fatal(ws, 'protocol_violation', 'session not authenticated')
      return
    }

    switch (frame.type) {
      case 'heartbeat':
        await this.onHeartbeat(session, frame.capabilities, frame.currentJobId ?? null)
        break
      case 'accept':
        await this.onAccept(session, frame.jobId)
        break
      case 'reject':
        await this.onReject(session, frame.jobId, frame.reason, frame.code)
        break
      case 'completeJson':
        await this.onCompleteJson(session, frame.jobId, frame.result, frame.prompt)
        break
      case 'fail':
        await this.onFail(session, frame.jobId, frame.error, frame.retryable)
        break
      case 'logBatch':
        await this.repo.ingestLogs(session.workerId, frame.entries)
        break
      case 'readyForMore':
        await this.dispatch.offerNextFor(session)
        break
      case 'progress': {
        const gameId = await keepJobStage(this.repo, session, frame, this.clock())
        if (gameId !== null) broadcastToClients(this.state, { type: 'jobsChanged', gameId })
        break
      }
      case 'lentRuns':
        await keepToldLentRuns(this.repo, this.state, session, frame.runs, this.clock())
        break
    }
  }

  /** Class-level handler for hibernatable WebSocket close. */
  async handleWebSocketClose(
    ws: WebSocket,
    _code: number,
    reason: string,
    wasClean: boolean,
  ): Promise<void> {
    const session = this.getStore().findByWs(ws)
    if (!session) return
    await this.endings.end(session, { reason: reason || 'worker disconnected', isLost: !wasClean })
    broadcastToClients(this.state, { type: 'workersChanged' })
  }

  /** A session that went idle since its last write records when it last heartbeated. */
  private async persistStatusChange(session: SessionRecord, now: number): Promise<void> {
    if (!session.authenticated || !session.persisted) return
    const status = workerLiveStatus(session.lastHeartbeatAt, now, session.currentJob !== null)
    if (status === session.persisted.status) return
    await this.repo.persistLastSeen(session.workerId, session.lastHeartbeatAt)
    // Patch the session as it is now, never the copy from before the write.
    const current = this.getStore().get(session.workerId)
    if (current)
      this.getStore().upsert({ ...current, persisted: { ...session.persisted, at: now, status } })
  }

  /** The sweep deadline came: closes sessions whose heartbeat has gone stale, then sets the next. */
  async handleAlarm(): Promise<void> {
    this.sweepAlarm.fired()
    const store = this.getStore()
    const now = this.clock()
    let swept = false
    for (const session of store.list()) {
      if (now - session.lastHeartbeatAt > this.staleHeartbeatMs) {
        // The session leaves the store here, so its close event will find nothing to release.
        await this.endings.end(session, { reason: 'heartbeat timeout', isLost: true })
        session.ws.close(closeCodeForError.internal_error, 'heartbeat timeout')
        swept = true
        continue
      }
      await this.persistStatusChange(session, now)
    }
    if (swept) broadcastToClients(this.state, { type: 'workersChanged' })
    await this.armSweep()
  }

  /** Keeps the alarm at the sweep deadline of the connected sessions (`SweepAlarm`). */
  private async armSweep(): Promise<void> {
    const heartbeats = this.getStore()
      .list()
      .map((session) => session.lastHeartbeatAt)
    await this.sweepAlarm.arm(sweepDeadline(heartbeats, this.staleHeartbeatMs))
  }

  /**
   * RPC entry point: called by the regular Worker when a job is
   * created/queued.  Finds an idle, capable, autoEnabled worker and
   * offers the job to it.  Loses-CAS races fall through to the next
   * candidate.
   */
  async notifyJobCreated(args: QueuedJob): Promise<void> {
    broadcastToClients(this.state, { type: 'jobsChanged', gameId: args.gameId })
    await this.dispatch.dispatchToBestCandidate(args)
  }

  /**
   * RPC entry point: called when a worker row is deleted via
   * `DELETE /workers/:id`. Closes the worker's live WS session with
   * `worker_deleted` (4004) and drops it from the store so a deleted
   * worker cannot keep receiving offers on an already-open socket. No-op
   * if the worker has no live session.
   */
  async disconnectWorker(workerId: string, reason = 'worker deleted'): Promise<void> {
    const store = this.getStore()
    const session = store.get(workerId)
    if (!session) return
    session.ws.close(closeCodeForError.worker_deleted, reason)
    store.remove(workerId)
  }

  /**
   * RPC entry point: called when a worker finishes a job via the
   * multipart HTTP `/complete` route.  That route doesn't go through
   * the orchestrator's session state, so the job's slot is freed here
   * before the next offer; the route wrote the rows itself.
   */
  async notifyJobCompleted({ workerId, jobId, gameId }: CompletedJob): Promise<void> {
    // The multipart route already wrote the row to `done`; broadcast the
    // change even if the in-memory session is gone (e.g. after a DO
    // restart) so the just-uploaded image surfaces in the UI immediately.
    broadcastToClients(this.state, { type: 'jobsChanged', gameId })
    ModelStay.jobMade(this.getStore(), { workerId, jobId })
    const session = this.dispatch.freeSlot(workerId, jobId)
    if (!session?.authenticated) return
    await this.dispatch.offerNextFor(session)
  }

  /** Every authenticated session, for the Workers view (`GET /live-workers`). */
  liveWorkers(): LiveWorker[] {
    return this.getStore()
      .listEligible()
      .map((session) => ({
        workerId: session.workerId,
        capabilities: session.capabilities,
        lastHeartbeatAt: session.lastHeartbeatAt,
        currentJobId: session.currentJob?.jobId ?? null,
      }))
  }

  /**
   * The studio paused or resumed this worker (`PATCH /workers/:id`). A paused worker keeps its
   * session and the job it already holds; a resumed one is offered the next job straight away.
   */
  async setWorkerPaused(workerId: string, paused: boolean): Promise<void> {
    const session = this.getStore().get(workerId)
    if (!session) return
    const updated: SessionRecord = { ...session, paused }
    this.getStore().upsert(updated)
    if (!paused) await this.dispatch.offerNextFor(updated)
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private async onHello(
    ws: WebSocket,
    authToken: string,
    capabilities: WorkerCapabilities,
    heldJobId: string | null,
  ): Promise<void> {
    const store = this.getStore()
    const session = store.findByWs(ws)
    if (!session) {
      this.fatal(ws, 'protocol_violation', 'unknown session')
      return
    }

    const expected = await this.repo.loadWorkerAuth(session.workerId)
    if (!expected) {
      this.fatal(ws, 'auth_failed', 'worker not registered')
      return
    }

    const providedHash = await sha256Hex(authToken)
    if (!constantTimeEqual(providedHash, expected.authTokenHash)) {
      this.fatal(ws, 'auth_failed', 'invalid auth token')
      return
    }

    await this.endings.written(session.workerId)
    const now = this.clock()
    await this.repo.persistHeartbeat(session.workerId, capabilities, heldJobId, now)
    const givenBack =
      heldJobId === null ? null : await this.dispatch.giveClaimBack(session.workerId, heldJobId)
    if (store.findByWs(ws) === undefined) {
      await this.endings.endCutShort(session, givenBack)
      return
    }
    const refreshed: SessionRecord = {
      ...session,
      // Counted from now, as an offer is: a job the worker then reports idle against is released.
      ...(givenBack === null ? {} : { currentJob: givenBack, lastOfferedAt: now }),
      capabilities,
      lastHeartbeatAt: now,
      authenticated: true,
      persisted: {
        at: now,
        fingerprint: heartbeatFingerprint(capabilities, heldJobId),
        status: 'online',
      },
      // A worker the studio holds arrives paused, so a reconnect cannot slip it back into the queue.
      paused: expected.paused === true,
    }
    store.upsert(refreshed)

    const contribution = await welcomeContributionOf(
      this.repo,
      session.workerId,
      capabilities.machineId,
    )
    sendFrame(ws, {
      type: 'welcome',
      workerId: session.workerId,
      serverTime: new Date(now).toISOString(),
      ...(contribution === null ? {} : { contribution }),
      ...(this.canonicalUrl === undefined ? {} : { canonicalUrl: this.canonicalUrl }),
      currentJobId: givenBack?.jobId ?? null,
      accepts: WORKER_ACCEPTED_FRAMES,
    })

    await this.armSweep()

    // A newly online worker changes the pool — refresh the UI.
    broadcastToClients(this.state, { type: 'workersChanged' })

    // A worker that named a job is busy with it, given back or not: its next idle heartbeat pulls.
    if (heldJobId === null) await this.dispatch.offerNextFor(refreshed)
  }

  private async onHeartbeat(
    session: SessionRecord,
    capabilities: WorkerCapabilities,
    currentJobId: string | null,
  ): Promise<void> {
    const now = this.clock()
    const written = {
      fingerprint: heartbeatFingerprint(capabilities, currentJobId),
      status: workerLiveStatus(now, now, session.currentJob !== null),
    }
    const persist = heartbeatNeedsPersist(session.persisted, written, now)
    if (persist) {
      await this.repo.persistHeartbeat(session.workerId, capabilities, currentJobId, now)
    }
    // Patch the session as it is now: a reject or an offer may have changed its slot during the
    // write, and writing back the copy from before it once kept a rejected job on the slot for good.
    // Its socket may have closed: a worker that went must not return to the store.
    const current = this.getStore().findByWs(session.ws)
    if (current === undefined) return
    const holding = currentJobId === null ? current.currentJob : null
    const heldLong =
      holding !== null &&
      current.lastOfferedAt !== undefined &&
      now - current.lastOfferedAt > HELD_OFFER_GRACE_MS
    // A switch flipped on the worker changes what it announces: its refusals no longer hold.
    const { refusedModels, ...kept } = current
    const switched =
      refusedModels !== undefined &&
      ModelRefusals.announcedChanged(current.capabilities, capabilities)
    if (switched) {
      telemetry.trace('workerConnections', 'worker announces anew: refused models forgotten', {
        workerId: session.workerId,
        models: Object.keys(refusedModels),
      })
    }
    const refreshed: SessionRecord = {
      ...kept,
      ...(refusedModels === undefined || switched ? {} : { refusedModels }),
      capabilities,
      lastHeartbeatAt: now,
      idleWhileHolding: heldLong ? (current.idleWhileHolding ?? 0) + 1 : 0,
      ...(persist ? { persisted: { at: now, ...written } } : {}),
    }
    this.getStore().upsert(refreshed)
    sendFrame(session.ws, { type: 'heartbeatAck' })
    await this.armSweep()
    if (holding !== null && (refreshed.idleWhileHolding ?? 0) >= HELD_OFFER_IDLE_HEARTBEATS) {
      // The worker says it is idle while the slot still holds an offer it never took: the offer
      // was lost. Back on the queue with no attempt counted, and the slot freed for the next job.
      telemetry.degraded('workerConnections', 'released an offer the worker no longer holds', {
        workerId: session.workerId,
        jobId: holding.jobId,
        heldMs: now - (current.lastOfferedAt ?? now),
      })
      await this.repo.requeueJob({
        jobId: holding.jobId,
        gameId: holding.gameId,
        workerId: session.workerId,
        place: 'last',
      })
      ModelStay.end(this.getStore(), session.workerId)
      const freed = await this.dispatch.endJob(session.workerId, holding.jobId)
      broadcastToClients(this.state, { type: 'jobsChanged', gameId: holding.gameId })
      if (freed) await this.dispatch.offerNextFor({ ...freed, idleWhileHolding: 0 })
      return
    }
    // Self-heal: an idle worker can be left holding no offer while jobs sit queued — a missed
    // `notifyJobCreated`, or a create-vs-complete race where the completion's `offerNextFor` ran
    // just before the new rows landed. Workers heartbeat regularly, so opportunistically pull the
    // next job whenever the worker reports idle and we hold no slot for it. Idempotent: offerNextFor
    // only claims via the D1 CAS and no-ops when a job is already reserved, so this can't double-book.
    if (currentJobId === null && !refreshed.currentJob) {
      await this.dispatch.offerNextFor(await this.settleStaleClaims(refreshed))
    }
  }

  /**
   * When a session's worker reports itself idle while the session holds no offer, settle the claims
   * D1 still pins on it (worker-pool.md, "Stale claims"): a studio restart drops sockets without a
   * close, so a claim the old session held is never released otherwise. Each settle spares the
   * claims within the grace, so it is the session's last only once the session itself has outlasted
   * it. A failed settle is logged and tried again on the next idle heartbeat.
   */
  private async settleStaleClaims(session: SessionRecord): Promise<SessionRecord> {
    if (session.claimsSettled) return session
    try {
      const now = this.clock()
      const { requeued, failed } = await this.repo.settleStaleClaims(session.workerId, now)
      if (requeued.length > 0 || failed.length > 0) {
        telemetry.trace('workerConnections', 'stale claims settled', {
          workerId: session.workerId,
          requeued: requeued.map((job) => job.jobId),
          failed,
        })
        const games = new Set(requeued.map((job) => job.gameId))
        for (const gameId of games) broadcastToClients(this.state, { type: 'jobsChanged', gameId })
      }
      // Patch the session as it is now: an offer may have landed while the settle ran, or its socket closed.
      const current = this.getStore().findByWs(session.ws)
      if (current === undefined) return session
      const claimsSettled = now - session.connectedAt > STALE_CLAIM_GRACE_MS
      const settled: SessionRecord = { ...current, claimsSettled }
      this.getStore().upsert(settled)
      return settled
    } catch (error) {
      telemetry.transient('workerConnections', 'stale claims could not be settled', {
        workerId: session.workerId,
        error,
      })
      return session
    }
  }

  private async onAccept(session: SessionRecord, jobId: string): Promise<void> {
    if (!session.currentJob || session.currentJob.jobId !== jobId) {
      this.fatal(session.ws, 'protocol_violation', `accept for unknown jobId ${jobId}`)
      return
    }
    // The claim stands since the offer was sent.
    RememberedRefusals.accepted(this.getStore(), session.workerId)
  }

  private async onReject(
    session: SessionRecord,
    jobId: string,
    reason: string,
    code?: WorkerRejectCode,
  ): Promise<void> {
    if (!session.currentJob || session.currentJob.jobId !== jobId) {
      // A late answer to an offer already released (the worker heartbeat idle while it weighed the
      // offer; worker-pool.md, "A slot the worker no longer holds"): the job is queued again already.
      const holding = session.currentJob?.jobId ?? null
      const detail = { workerId: session.workerId, jobId, holding }
      telemetry.degraded('workerConnections', 'late reject ignored', detail)
      return
    }
    const gameId = session.currentJob.gameId
    broadcastToClients(this.state, { type: 'jobsChanged', gameId })
    const refusal = { workerId: session.workerId, jobId, code }
    RememberedRefusals.refused(this.getStore(), refusal, this.clock())
    if (isTransientReject(reason, code)) {
      // The worker declined because it is busy / paused (often a job we lost track of across a DO
      // restart) — not the job's fault. Put it straight back on the queue WITHOUT counting an
      // attempt, and do NOT immediately re-offer: re-offering would spin against the still-busy
      // worker and burn every queued job's attempts. The worker pulls the queue again when it goes
      // idle (notifyJobCompleted / the idle-heartbeat self-heal).
      const { workerId } = session
      await this.repo.requeueJob({ jobId, gameId, workerId, place: 'kept' })
      await this.dispatch.endJob(session.workerId, jobId)
      return
    }
    await this.repo.releaseClaim({
      jobId,
      gameId,
      workerId: session.workerId,
      previousAttempts: session.currentJob.attempts,
      maxAttempts: this.maxAttempts,
      reason,
      isLost: false,
    })
    ModelStay.end(this.getStore(), session.workerId)
    const current = await this.dispatch.endJob(session.workerId, jobId)
    if (current) await this.dispatch.offerNextFor(current)
  }

  private async onCompleteJson(
    session: SessionRecord,
    jobId: string,
    result: unknown,
    prompt: string | undefined,
  ): Promise<void> {
    if (!session.currentJob || session.currentJob.jobId !== jobId) {
      this.fatal(session.ws, 'protocol_violation', `completeJson for unknown jobId ${jobId}`)
      return
    }
    await this.repo.markJobDoneJson({
      workerId: session.workerId,
      jobId,
      gameId: session.currentJob.gameId,
      resultJson: JSON.stringify(result),
      prompt: prompt ?? null,
    })
    const gameId = session.currentJob.gameId
    ModelStay.jobMade(this.getStore(), { workerId: session.workerId, jobId })
    const current = await this.dispatch.endJob(session.workerId, jobId)
    sendFrame(session.ws, { type: 'completeAck', jobId })
    broadcastToClients(this.state, { type: 'jobsChanged', gameId })
    this.jobEnded(jobId)
    if (current) await this.dispatch.offerNextFor(current)
  }

  private async onFail(
    session: SessionRecord,
    jobId: string,
    error: string,
    retryable: boolean,
  ): Promise<void> {
    if (!session.currentJob || session.currentJob.jobId !== jobId) {
      this.fatal(session.ws, 'protocol_violation', `fail for unknown jobId ${jobId}`)
      return
    }
    await this.repo.failJob({
      jobId,
      gameId: session.currentJob.gameId,
      workerId: session.workerId,
      error,
      retryable,
      previousAttempts: session.currentJob.attempts,
      maxAttempts: this.maxAttempts,
    })
    const gameId = session.currentJob.gameId
    ModelStay.end(this.getStore(), session.workerId)
    const current = await this.dispatch.endJob(session.workerId, jobId)
    sendFrame(session.ws, { type: 'failAck', jobId })
    broadcastToClients(this.state, { type: 'jobsChanged', gameId })
    this.jobEnded(jobId)
    if (current) await this.dispatch.offerNextFor(current)
  }

  private emitProtocolFailure(ws: WebSocket, failure: ParseFailure): void {
    const detail = failure.detail ? `${failure.reason}: ${failure.detail}` : failure.reason
    return this.fatal(ws, 'protocol_violation', detail)
  }

  private fatal(ws: WebSocket, code: WorkerErrorCode, message: string): void {
    sendFrame(ws, { type: 'error', code, message })
    const closeCode: WsCloseCode = closeCodeForError[code]
    ws.close(closeCode, message)
    const session = this.getStore().findByWs(ws)
    if (session) this.getStore().remove(session.workerId)
  }

  /**
   * Lazily rebuild the session map from the runtime's WebSocket list.
   * After hibernation wake-up `getWebSockets()` returns the live
   * connections + their attachments; we materialise them once per DO
   * instance lifetime.
   */
  private getStore(): SessionStore {
    if (this.store) return this.store
    this.store = rebuildSessions(this.state.getWebSockets())
    return this.store
  }
}

/**
 * An offer the worker reports idle against is released only once it is older than this: a heartbeat
 * sent before the offer arrived says idle too. Safe range 30 s to 5 min.
 */
const HELD_OFFER_GRACE_MS = 60_000
/** Idle heartbeats in a row, past the grace, that release a held offer. */
const HELD_OFFER_IDLE_HEARTBEATS = 2

// Make the unused CurrentJob export linkable so the type isn't tree-shaken
// out of the typings consumers may use.
