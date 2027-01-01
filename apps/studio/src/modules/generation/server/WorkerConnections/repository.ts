/**
 * D1 facade used by the WorkerConnections orchestrator.
 *
 * Every D1 round-trip the orchestrator makes goes through this
 * interface so the orchestrator stays single-responsibility and the
 * tests can drive deterministic behaviour without spinning up a
 * runtime.
 */
import { and, eq, sql } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkers } from '../../../../server/db/graphicsSchema'
import type { WorkerCapabilities, WorkerContribution, WorkerLogEntry } from '../../../../shared'
import type { LentRun } from '../../../../shared/types/lentRun'
import { countCompletion, readContribution, tagContributions } from '../contribution'
import { keepLentRuns } from '../lending/lentRuns'
import { nextTry } from '../retryPlan'
import { RunInputs } from '../roles/runInputs'
import { nowIso } from '../routes/timestamps'
import { VERIFICATION_GAME_ID, writeJsonLiveCheck } from '../verification/liveCheck'
import { ingestLogs } from '../workerLogStore'
import {
  claimJobForWorker,
  claimOn,
  findQueuedJobForWorker,
  giveClaimBack,
  noteClaimOver,
  releaseClaim,
  settleStaleClaimsHeldBy,
  type AskedFrom,
  type AskingOrder,
  type QueuedJobNotice,
  type QueuedJobRow,
} from './candidateSelection'
import { FailedOn } from './failedOn'
import { heartbeatColumns } from './liveness'
import type { CurrentJob } from './sessionStore'

const MAX_ATTEMPTS_DEFAULT = 3

export type WorkerConnectionsRepository = {
  loadWorkerAuth(workerId: string): Promise<{ authTokenHash: string; paused?: boolean } | null>

  /** Write the worker row from a heartbeat taken at `heartbeatAt` (`Date.now()`). */
  persistHeartbeat(
    workerId: string,
    capabilities: WorkerCapabilities,
    currentJobId: string | null,
    heartbeatAt: number,
  ): Promise<void>

  /** Write only the row's `lastHeartbeatAt` (a status change or the session's end). */
  persistLastSeen(workerId: string, heartbeatAt: number): Promise<void>

  setWorkerCurrentJob(workerId: string, jobId: string | null): Promise<void>

  /**
   * The queued job the worker takes next: the one that waited longest, in the order its refusals and
   * its last jobs ask for, skipping the jobs it leaves to others.
   */
  findQueuedJobForWorker(
    capabilities: WorkerCapabilities,
    asking: AskingOrder,
    isLeftToOthers: (job: QueuedJobRow) => boolean,
    from?: AskedFrom,
  ): Promise<QueuedJobRow | null>

  claimJobForWorker(args: { jobId: string; gameId: string; workerId: string }): Promise<boolean>

  /**
   * Give a worker back its claim on the job it still runs after a reconnect (worker-pool.md, "A job
   * in flight across a reconnect"); `null` when the job is no longer that run's.
   */
  giveClaimBack(args: { jobId: string; workerId: string }): Promise<CurrentJob | null>

  releaseClaim(args: {
    jobId: string
    gameId: string
    workerId: string
    previousAttempts: number
    maxAttempts: number
    reason: string
    isLost: boolean
  }): Promise<void>

  /**
   * Settle the claims D1 still pins on a worker that says it holds no job (worker-pool.md, "Stale
   * claims"): recent ones back on the queue, day-old ones failed.
   */
  settleStaleClaims(
    workerId: string,
    now: number,
  ): Promise<{ requeued: QueuedJobNotice[]; failed: string[] }>

  /**
   * Put a claimed job straight back on the queue WITHOUT counting an attempt. Used when a worker
   * declines an offer for a transient reason (it is busy / paused), which is not the job's fault —
   * counting it as a failure would exhaust `maxAttempts` and fail healthy jobs whenever several are
   * queued against one busy worker (e.g. "generate all" with a slow model). A job turned down keeps
   * its place in line; one whose offer went unanswered goes last, so it never blocks the others.
   */
  requeueJob(args: {
    jobId: string
    gameId: string
    workerId: string
    place: 'kept' | 'last'
  }): Promise<void>

  /** Mark the job `done` and count it in `workerId`'s contribution, in one batch. */
  markJobDoneJson(args: {
    workerId: string
    jobId: string
    gameId: string
    resultJson: string
    prompt: string | null
  }): Promise<void>

  failJob(args: {
    jobId: string
    gameId: string
    /** The worker it failed on; absent when no worker ran it. */
    workerId?: string
    error: string
    retryable: boolean
    previousAttempts: number
    maxAttempts: number
  }): Promise<void>

  /**
   * Load the full set of fields the orchestrator needs to build a
   * `JobClaimResponse` for an offer.  Returns `null` if the job row
   * is gone (e.g. cancelled between CAS and offer).
   *
   * Workers are offered jobs strictly via this loader after the CAS
   * succeeds; the orchestrator refuses to offer a row whose `task`
   * or `modelSource` is `NULL` (it marks the job failed instead).
   */
  loadJobForOffer(jobId: string): Promise<{
    id: string
    gameId: string
    model: string | null
    vramGbEstimate: number
    attempts: number
    prompt: string | null
    task: string | null
    modelSource: string | null
  } | null>

  /**
   * Keep the stage the worker named for a job (worker-pool.md, "Stage progress"); false when `workerId` no longer
   * holds the job claimed, and nothing is kept.
   */
  recordJobProgress(args: {
    jobId: string
    gameId: string
    workerId: string
    progressJson: string
  }): Promise<boolean>

  /** Tag the worker's untagged ledger rows with its machine id (worker-pool.md#contribution). */
  tagContributions(workerId: string, machineId: string): Promise<number>

  /** The worker's contribution, with every worker on its machine. */
  readContribution(workerId: string, machineId: string | undefined): Promise<WorkerContribution>

  ingestLogs(workerId: string, entries: readonly WorkerLogEntry[]): Promise<void>

  /** Keep what a worker runs for another machine; whether a page would show a change. */
  keepLentRuns(workerId: string, runs: readonly LentRun[], now: number): Promise<boolean>
}

export function createRepository(database: GraphicsDatabase): WorkerConnectionsRepository {
  return {
    async loadWorkerAuth(workerId) {
      const row = await database
        .select({ authTokenHash: studioWorkers.authTokenHash, paused: studioWorkers.paused })
        .from(studioWorkers)
        .where(eq(studioWorkers.id, workerId))
        .get()
      return row === undefined
        ? null
        : { authTokenHash: row.authTokenHash, paused: row.paused === 1 }
    },

    async persistHeartbeat(workerId, capabilities, currentJobId, heartbeatAt) {
      await database
        .update(studioWorkers)
        .set({
          ...heartbeatColumns(capabilities, currentJobId),
          lastHeartbeatAt: new Date(heartbeatAt).toISOString(),
        })
        .where(eq(studioWorkers.id, workerId))
        .run()
    },

    async persistLastSeen(workerId, heartbeatAt) {
      await database
        .update(studioWorkers)
        .set({ lastHeartbeatAt: new Date(heartbeatAt).toISOString() })
        .where(eq(studioWorkers.id, workerId))
        .run()
    },

    async setWorkerCurrentJob(workerId, jobId) {
      await database
        .update(studioWorkers)
        .set({ currentJobId: jobId ?? null })
        .where(eq(studioWorkers.id, workerId))
        .run()
    },

    findQueuedJobForWorker(capabilities, asking, isLeftToOthers, from) {
      return findQueuedJobForWorker(database, capabilities, asking, isLeftToOthers, from)
    },

    claimJobForWorker(args) {
      return claimJobForWorker(database, args)
    },

    giveClaimBack(args) {
      return giveClaimBack(database, args)
    },

    settleStaleClaims(workerId, now) {
      return settleStaleClaimsHeldBy(database, workerId, now)
    },
    releaseClaim(args) {
      return releaseClaim(database, args)
    },

    async requeueJob({ place, ...claim }) {
      const requeued = await database
        .update(graphicsJobs)
        .set({
          status: 'queued',
          claimedBy: null,
          claimedAt: null,
          startedAt: null,
          ...(place === 'last' ? { queuedAt: nowIso() } : {}),
          updatedAt: nowIso(),
        })
        .where(claimOn(claim))
        .run()
      noteClaimOver(requeued, claim)
    },

    async markJobDoneJson({ workerId, jobId, gameId, resultJson, prompt }) {
      const set: Record<string, unknown> = {
        status: 'done',
        generatedAt: new Date().toISOString(),
        completedAt: nowIso(),
        resultJson,
        updatedAt: nowIso(),
      }
      if (prompt !== null) set.prompt = prompt
      await database.batch([
        countCompletion(database, { workerId, jobId, gameId }),
        database
          .update(graphicsJobs)
          .set(set)
          .where(and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.gameId, gameId))),
      ])
      if (gameId === VERIFICATION_GAME_ID) await writeJsonLiveCheck(database, jobId)
    },

    async failJob({ jobId, gameId, workerId, error, retryable, previousAttempts, maxAttempts }) {
      const now = Date.now()
      const job = and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.gameId, gameId))
      const failed = await database
        .update(graphicsJobs)
        .set({
          ...nextTry({ gameId, previousAttempts, maxAttempts, retryable, now }),
          ...(workerId === undefined ? {} : { failedOn: FailedOn.with(workerId, now) }),
          lastError: RunInputs.unsaid(error),
          claimedBy: null,
          claimedAt: null,
          startedAt: null,
          queuedAt: nowIso(),
          updatedAt: nowIso(),
        })
        .where(workerId === undefined ? job : claimOn({ jobId, gameId, workerId }))
        .run()
      if (workerId !== undefined) noteClaimOver(failed, { jobId, workerId })
    },

    async recordJobProgress({ jobId, gameId, workerId, progressJson }) {
      const result = await database
        .update(graphicsJobs)
        .set({ progressJson })
        .where(
          and(
            eq(graphicsJobs.id, jobId),
            eq(graphicsJobs.gameId, gameId),
            eq(graphicsJobs.status, 'claimed'),
            eq(graphicsJobs.claimedBy, workerId),
            // A stage named again (a worker repeats it when it reconnects) keeps its first time.
            sql`(json_extract(${graphicsJobs.progressJson}, '$.step') IS NOT json_extract(${progressJson}, '$.step')
              OR json_extract(${graphicsJobs.progressJson}, '$.stage') IS NOT json_extract(${progressJson}, '$.stage'))`,
          ),
        )
        .run()
      return result.meta.changes === 1
    },

    async loadJobForOffer(jobId) {
      const row = await database
        .select({
          id: graphicsJobs.id,
          gameId: graphicsJobs.gameId,
          model: graphicsJobs.model,
          vramGbEstimate: graphicsJobs.vramGbEstimate,
          attempts: graphicsJobs.attempts,
          prompt: graphicsJobs.prompt,
          task: graphicsJobs.task,
          modelSource: graphicsJobs.modelSource,
        })
        .from(graphicsJobs)
        .where(eq(graphicsJobs.id, jobId))
        .get()
      return row ?? null
    },

    async ingestLogs(workerId, entries) {
      await ingestLogs(database, workerId, entries)
    },

    keepLentRuns(workerId, runs, now) {
      return keepLentRuns(database, workerId, runs, now)
    },

    tagContributions(workerId, machineId) {
      return tagContributions(database, workerId, machineId)
    },

    readContribution(workerId, machineId) {
      return readContribution(database, workerId, machineId)
    },
  }
}

export { MAX_ATTEMPTS_DEFAULT }
