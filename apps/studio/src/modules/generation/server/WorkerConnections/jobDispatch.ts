import type { JobClaimResponse } from '../../../../shared'
import { telemetry } from '../../../../shared/telemetry'
import {
  explainEligibility,
  isLeftToOthers,
  pickWorkerForJob,
  type AskingOrder,
  type ConnectedWorker,
  type QueuedJob,
} from './candidateSelection'
import { MemoryShortages } from './memoryShortages'
import { ModelRefusals } from './modelRefusals'
import { ModelStay } from './modelStay'
import { parseModelSourceJson } from './parseModelSource'
import { readTaskJson } from './parseTask'
import type { WorkerConnectionsRepository } from './repository'
import type { SessionEnd } from './sessionEndings'
import type { CurrentJob, SessionRecord, SessionStore } from './sessionStore'
import { broadcastToClients, sendFrame } from './workerTransport'

type StoredJob = {
  id: string
  gameId: string
  model: string | null
  vramGbEstimate: number
  attempts: number
  prompt: string | null
  ext?: string
  task?: string | null
  /** JSON-encoded `ModelSource` (download + engine + CLI args). */
  modelSource?: string | null
}

type JobDispatchOptions = {
  readonly state: DurableObjectState
  readonly repository: WorkerConnectionsRepository
  readonly clock: () => number
  readonly maxAttempts: number
  readonly store: () => SessionStore
}

/**
 * Matches queued jobs to connected workers: offers the next fitting job to a worker that frees
 * up, dispatches a new job to its best candidate, and reserves, commits and releases the claims
 * that hold them.
 */
export class JobDispatch {
  private readonly state: DurableObjectState
  private readonly repo: WorkerConnectionsRepository
  private readonly clock: () => number
  private readonly maxAttempts: number
  private readonly getStore: () => SessionStore

  constructor(options: JobDispatchOptions) {
    this.state = options.state
    this.repo = options.repository
    this.clock = options.clock
    this.maxAttempts = options.maxAttempts
    this.getStore = options.store
  }

  /**
   * The claim on the job `workerId` still holds after a reconnect, given back (worker-pool.md, "A job
   * in flight across a reconnect"), or `null` when the job is no longer its.
   */
  async giveClaimBack(workerId: string, jobId: string): Promise<CurrentJob | null> {
    const claim = await this.repo.giveClaimBack({ jobId, workerId })
    const said = claim === null ? 'claim not given back' : 'claim given back'
    telemetry.trace('workerConnections', said, { workerId, jobId })
    if (claim !== null) {
      broadcastToClients(this.state, { type: 'jobsChanged', gameId: claim.gameId })
    }
    return claim
  }

  async releaseHeldJob(session: SessionRecord, { reason, isLost }: SessionEnd): Promise<void> {
    if (!session.currentJob) return
    await this.repo.releaseClaim({
      jobId: session.currentJob.jobId,
      gameId: session.currentJob.gameId,
      workerId: session.workerId,
      previousAttempts: session.currentJob.attempts,
      maxAttempts: this.maxAttempts,
      reason,
      isLost,
    })
    await this.repo.setWorkerCurrentJob(session.workerId, null)
    broadcastToClients(this.state, { type: 'jobsChanged', gameId: session.currentJob.gameId })
  }

  /**
   * Look for the queued job that is next for this worker and
   * CAS-claim it; on success, send an `offer`.
   * Loops on CAS races up to a small bound so a flurry of new jobs
   * doesn't starve.
   */
  async offerNextFor(caller: SessionRecord): Promise<void> {
    const store = this.getStore()
    for (let attempt = 0; attempt < 5; attempt++) {
      // The session as it is now, not as the caller saw it before its awaits: an offer made
      // meanwhile (dispatchToBestCandidate, another handler) already holds the slot.
      const fresh = store.get(caller.workerId)
      if (!fresh) return
      if (fresh.currentJob) return
      // A paused worker keeps its connection but takes no new job.
      if (fresh.paused) return
      const asking = askingOrder(fresh, this.clock())
      const candidate = (await this.repo.findQueuedJobForWorker(
        fresh.capabilities,
        asking,
        (job) => isLeftToOthers(this.connectedWorkers(), job, fresh.workerId, this.clock()),
        { workerId: fresh.workerId, now: this.clock() },
      )) as StoredJob | null
      if (!candidate) return
      const session = store.get(caller.workerId)
      if (!session || session.currentJob || session.paused) return
      // Optimistically claim the slot in-memory before yielding to the
      // CAS so any concurrent dispatchToBestCandidate / offerNextFor
      // call sees us as busy.  Revert on lost race.
      const reserved = this.reserve(session, {
        jobId: candidate.id,
        gameId: candidate.gameId,
        attempts: candidate.attempts,
        ...(candidate.model === null ? {} : { model: candidate.model }),
      })
      const won = await this.repo.claimJobForWorker({
        jobId: candidate.id,
        gameId: candidate.gameId,
        workerId: session.workerId,
      })
      if (!won) {
        this.freeSlot(session.workerId, candidate.id)
        continue
      }
      telemetry.trace('dispatch', 'Offering a free worker its next job', {
        workerId: session.workerId,
        jobId: candidate.id,
        model: candidate.model,
        staysWith: asking.first,
      })
      await this.commitOffer(reserved, candidate)
      return
    }
  }

  /**
   * Pick the best connected worker for a freshly-created queued job
   * and CAS-claim it for them.  Loses-race iterations skip the
   * losing worker and try the next-best.
   */
  async dispatchToBestCandidate(job: QueuedJob): Promise<void> {
    const store = this.getStore()
    const tried = new Set<string>()
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidates = store
        .listEligible()
        .filter((s) => !tried.has(s.workerId))
        .map((session) => toConnectedWorker(session, this.clock()))
      const choice = pickWorkerForJob(candidates, job)
      // Why each worker could or could not take it, so a timeline can be explained from logs.
      telemetry.trace('dispatch', 'Dispatching a queued job', {
        jobId: job.jobId,
        kind: job.kind,
        vramGbEstimate: job.vramGbEstimate,
        chosen: choice?.workerId ?? null,
        workers: explainEligibility(candidates, job),
      })
      if (!choice) return
      tried.add(choice.workerId)
      const session = store.get(choice.workerId)
      /* istanbul ignore next -- defensive: worker removed between pickWorkerForJob and store.get */
      if (!session) return
      // Optimistically reserve the worker's slot in-memory BEFORE
      // yielding to the D1 CAS.  Without this, multiple concurrent
      // notifyJobCreated calls (DOs serve fetch calls in parallel)
      // would all see the worker as idle, all win their CAS on
      // different rows, and all offer different jobs to the same
      // worker.
      const reserved = this.reserve(session, {
        jobId: job.jobId,
        gameId: job.gameId,
        attempts: 0,
        model: job.model,
      })
      const won = await this.repo.claimJobForWorker({
        jobId: job.jobId,
        gameId: job.gameId,
        workerId: choice.workerId,
      })
      if (!won) {
        this.freeSlot(choice.workerId, job.jobId)
        continue
      }
      // CAS won — load the full row so commitOffer has task + modelSource.
      // Without this we'd offer a bare claim that the worker would reject.
      const full = await this.repo.loadJobForOffer(job.jobId)
      if (!full) {
        // Row vanished between CAS and load (delete by cancel route?).
        // Roll the reservation back and stop — no fallback offers.
        this.freeSlot(choice.workerId, job.jobId)
        return
      }
      await this.commitOffer(reserved, {
        id: full.id,
        gameId: full.gameId,
        model: full.model ?? job.model,
        vramGbEstimate: full.vramGbEstimate,
        attempts: full.attempts,
        prompt: full.prompt,
        task: full.task,
        modelSource: full.modelSource,
      })
      return
    }
  }

  /** Every worker that said hello, as the matcher reads it. */
  private connectedWorkers(): ConnectedWorker[] {
    return this.getStore()
      .listEligible()
      .map((session) => toConnectedWorker(session, this.clock()))
  }

  /**
   * Mark the worker's in-memory session as carrying `job` so concurrent
   * dispatchers skip it.  Returns the refreshed record so the caller
   * can pass it on to `commitOffer` once the D1 CAS succeeds.
   */
  private reserve(session: SessionRecord, job: CurrentJob): SessionRecord {
    // The offer time is what round robin goes by (pickWorkerForJob).
    const refreshed: SessionRecord = { ...session, currentJob: job, lastOfferedAt: this.clock() }
    this.getStore().upsert(refreshed)
    return refreshed
  }

  /**
   * The job `jobId` ended (completed, failed, rejected): free the worker's slot, but only while it
   * still holds `jobId`. Each handler awaits D1 first, and an offer made meanwhile must survive. D1
   * is written while the store still shows the slot taken, so no new offer can land between the two.
   * Answers the session as it is now.
   */
  async endJob(workerId: string, jobId: string): Promise<SessionRecord | undefined> {
    const before = this.getStore().get(workerId)
    if (!before || before.currentJob?.jobId !== jobId) return before
    await this.repo.setWorkerCurrentJob(workerId, null)
    return this.freeSlot(workerId, jobId)
  }

  /**
   * Free the worker's slot in memory, but only while it still holds `jobId`: a job offered meanwhile
   * keeps it. Answers the session as it is now.
   */
  freeSlot(workerId: string, jobId: string): SessionRecord | undefined {
    const current = this.getStore().get(workerId)
    if (!current || current.currentJob?.jobId !== jobId) return current
    const cleared: SessionRecord = { ...current, currentJob: null }
    this.getStore().upsert(cleared)
    return cleared
  }

  private async commitOffer(session: SessionRecord, candidate: StoredJob): Promise<void> {
    // `model`, `task`, and `modelSource` are required on the wire.
    // The promote / create / retry routes populate them via the
    // registry resolver (Phase F); if any is missing here it's a bug
    // or a row that pre-dates the registry.  We fail the job loudly
    // rather than silently synthesising a placeholder — see decision
    // D-b (no synthetic fallback) + decision "no legacy".
    const read = readTaskJson(candidate.task)
    const modelSource = parseModelSourceJson(candidate.modelSource)
    if (!read.ok && read.violation.kind === 'unreadable' && candidate.model && modelSource) {
      // Present but unreadable: most likely a task shape newer than this build, during a rollout (issue #52). A
      // counted, retryable failure: the next offer, on the new build, reads it; a row that never reads ends at the cap.
      await this.repo.failJob({
        jobId: candidate.id,
        gameId: candidate.gameId,
        error: `cannot offer: this build cannot read the task (${read.violation.reason}); another try may, on a newer build`,
        retryable: true,
        previousAttempts: candidate.attempts,
        maxAttempts: this.maxAttempts,
      })
      this.freeSlot(session.workerId, candidate.id)
      broadcastToClients(this.state, { type: 'jobsChanged', gameId: candidate.gameId })
      return
    }
    const task = read.ok ? read.value : undefined
    if (!candidate.model || !task || !modelSource) {
      const missing = [!candidate.model && 'model', !task && 'task', !modelSource && 'modelSource']
        .filter(Boolean)
        .join(' + ')
      await this.repo.failJob({
        jobId: candidate.id,
        gameId: candidate.gameId,
        error: `cannot offer: missing ${missing} on graphicsJobs row`,
        retryable: false,
        previousAttempts: candidate.attempts,
        maxAttempts: this.maxAttempts,
      })
      this.freeSlot(session.workerId, candidate.id)
      broadcastToClients(this.state, { type: 'jobsChanged', gameId: candidate.gameId })
      return
    }
    await this.repo.setWorkerCurrentJob(session.workerId, candidate.id)
    const currentJob: CurrentJob = {
      jobId: candidate.id,
      gameId: candidate.gameId,
      attempts: candidate.attempts,
      model: candidate.model,
    }
    // The session as it is now: while D1 wrote the claim its worker may have gone, come back on
    // another socket, or been paused. A worker that went must not return to the store.
    const current = this.getStore().get(session.workerId)
    const isHere = current?.ws === session.ws
    if (isHere) this.getStore().upsert({ ...current, currentJob })
    const claim: JobClaimResponse = {
      jobId: candidate.id,
      gameId: candidate.gameId,
      assetName: candidate.id,
      model: candidate.model,
      vramGbEstimate: candidate.vramGbEstimate,
      task,
      modelSource,
    }
    if (!isHere || !sendFrame(session.ws, { type: 'offer', claim })) {
      // The socket closed under the offer; its close may already be handled, so nothing else would
      // put the job back.
      telemetry.trace('workerConnections', 'offer undeliverable: its job goes back', {
        workerId: session.workerId,
        jobId: candidate.id,
      })
      await this.releaseHeldJob(
        { ...session, currentJob },
        { reason: 'offer undeliverable: worker socket closed', isLost: false },
      )
      if (isHere) this.freeSlot(session.workerId, candidate.id)
      return
    }
    // The job just moved to `claimed` — reflect the badge change live.
    broadcastToClients(this.state, { type: 'jobsChanged', gameId: candidate.gameId })
  }
}

/** What the worker's refusals and its last jobs make of its next offer. */
const askingOrder = (session: SessionRecord, now: number): AskingOrder => ({
  notNow: [
    ...ModelRefusals.active(session.refusedModels, now),
    ...MemoryShortages.waiting(session.memoryShortages, now),
  ],
  last: MemoryShortages.askedLast(session.memoryShortages, now),
  first: ModelStay.modelAt(session.modelStay, now),
})

function toConnectedWorker(session: SessionRecord, now: number): ConnectedWorker {
  const refusedModels = ModelRefusals.active(session.refusedModels, now)
  const shortOfMemoryFor = MemoryShortages.waiting(session.memoryShortages, now)
  return {
    workerId: session.workerId,
    capabilities: session.capabilities,
    currentJobId: session.currentJob?.jobId ?? null,
    paused: session.paused,
    connectedAt: session.connectedAt,
    ...(session.lastOfferedAt === undefined ? {} : { lastOfferedAt: session.lastOfferedAt }),
    ...(refusedModels.length === 0 ? {} : { refusedModels }),
    ...(shortOfMemoryFor.length === 0 ? {} : { shortOfMemoryFor }),
  }
}
