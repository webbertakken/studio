/**
 * Wire-format types for the WebSocket worker channel.
 *
 * The Rust studio-worker registers over HTTP, then holds a single
 * WebSocket session to the `WorkerConnections` Durable Object.  All
 * worker-side traffic except the multipart result upload flows over
 * that socket as JSON frames tagged by `type`.
 *
 * `WorkerInbound` = client → server frames.
 * `WorkerOutbound` = server → client frames.
 *
 * Both unions are discriminated by the lowercase camelCase `type` field
 * so a single `switch` covers every case at parse time.
 */
import type { JobStage } from './jobProgress'
import type { LentRun } from './lentRun'
import type {
  JobClaimResponse,
  WorkerCapabilities,
  WorkerContribution,
  WorkerLogEntry,
} from './worker'

// ---------------------------------------------------------------------------
// Client → server frames
// ---------------------------------------------------------------------------

/** First message after upgrade — authenticates the connection. */
type WorkerHelloFrame = {
  readonly type: 'hello'
  readonly authToken: string
  readonly capabilities: WorkerCapabilities
  /**
   * The job the worker still holds from its last session: one that runs, or whose outcome was never
   * acknowledged (worker-pool.md, "A job in flight across a reconnect"). Older workers send none.
   */
  readonly currentJobId?: string | null
}

/** Sent every ~5 s.  Mirrors the old `POST /workers/:id/heartbeat`. */
type WorkerHeartbeatFrame = {
  readonly type: 'heartbeat'
  readonly capabilities: WorkerCapabilities
  readonly currentJobId?: string | null
}

/** Accept a pending offer.  Idempotent: re-sending for the same jobId is a no-op. */
type WorkerAcceptFrame = {
  readonly type: 'accept'
  readonly jobId: string
}

/**
 * Structured reason class for a reject.  Lets `isTransientReject`
 * branch on a stable code instead of regex-matching the free-text
 * `reason` (rewording a worker message must never silently turn a
 * no-attempt requeue into an attempt-burning release).  Mirrors
 * `RejectCode` in the worker's `src/ws/types.rs`.
 */
export type WorkerRejectCode = 'busy' | 'paused' | 'insufficient_memory' | 'model_switched_off'

/** Every reject code this studio knows; any other degrades to the free-text reason. */
export const WORKER_REJECT_CODES: readonly WorkerRejectCode[] = [
  'busy',
  'paused',
  'insufficient_memory',
  'model_switched_off',
]

/**
 * Reject a pending offer (e.g. model just unloaded, GPU now busy).
 * The DO releases the claim and picks another candidate.
 */
type WorkerRejectFrame = {
  readonly type: 'reject'
  readonly jobId: string
  readonly reason: string
  /** Optional structured class; old workers don't send it. */
  readonly code?: WorkerRejectCode
}

/**
 * Complete a job whose result is structured JSON (LLM / STT).
 * Binary outputs (image / audio / video) use the multipart HTTP
 * `POST /workers/:id/jobs/:jobId/complete` route instead.
 */
type WorkerCompleteJsonFrame = {
  readonly type: 'completeJson'
  readonly jobId: string
  readonly result: unknown
  readonly prompt?: string
}

/**
 * Mark a claimed job as failed.  `retryable` flips the job back to
 * `queued` (attempts++) when set; otherwise the job ends in `failed`.
 */
type WorkerFailFrame = {
  readonly type: 'fail'
  readonly jobId: string
  readonly error: string
  readonly retryable: boolean
}

/**
 * Batched log entries — replaces the old `POST /workers/:id/logs`.
 * The DO writes them into the same `workerLogs` D1 table the
 * LogViewer already reads from.
 */
type WorkerLogBatchFrame = {
  readonly type: 'logBatch'
  readonly entries: readonly WorkerLogEntry[]
}

/**
 * Sent by the worker right after a successful multipart HTTP
 * `complete` so the DO can immediately offer the next job without
 * waiting for the heartbeat tick.
 */
type WorkerReadyForMoreFrame = {
  readonly type: 'readyForMore'
}

/**
 * The stage a job of several is in (worker-pool.md, "Stage progress"); optional, and sent only to a studio whose
 * `welcome` lists it. Mirrors `Progress` in the worker's `src/ws/types.rs`.
 */
type WorkerProgressFrame = JobStage & {
  readonly type: 'progress'
  readonly jobId: string
}

/**
 * All that the machine runs for another one now, and what of it ended since (worker-pool.md, "Lent runs"); optional,
 * as `progress` is. Mirrors `LentRuns` in the worker's `src/ws/types.rs`.
 */
type WorkerLentRunsFrame = {
  readonly type: 'lentRuns'
  readonly runs: ReadonlyArray<LentRun>
}

export type WorkerInbound =
  | WorkerHelloFrame
  | WorkerHeartbeatFrame
  | WorkerAcceptFrame
  | WorkerRejectFrame
  | WorkerCompleteJsonFrame
  | WorkerFailFrame
  | WorkerLogBatchFrame
  | WorkerReadyForMoreFrame
  | WorkerProgressFrame
  | WorkerLentRunsFrame

/**
 * The optional inbound frames this studio takes, listed in `welcome`: a worker sends one only to a studio that lists
 * it, because an unknown frame closes the socket.
 */
export const WORKER_ACCEPTED_FRAMES = ['progress', 'lentRuns'] as const satisfies ReadonlyArray<
  WorkerInbound['type']
>

// ---------------------------------------------------------------------------
// Server → client frames
// ---------------------------------------------------------------------------

/** First response after a successful `hello`. */
type WorkerWelcomeFrame = {
  readonly type: 'welcome'
  readonly workerId: string
  readonly serverTime: string
  /** Absent when the studio could not read it (worker-pool.md#contribution). */
  readonly contribution?: WorkerContribution
  /**
   * Where this studio wants workers to connect; a worker that reaches it with its own token there
   * moves to it, and falls back to the old URL if it cannot (DECISIONS.md, the split).
   */
  readonly canonicalUrl?: string
  /**
   * The job this studio counts as the worker's: the one `hello` named, its claim given back, or
   * `null`. A worker sends frames about a job of an earlier session only when it is named here.
   */
  readonly currentJobId: string | null
  /** The optional frames this studio takes (`WORKER_ACCEPTED_FRAMES`); an older studio lists none. */
  readonly accepts?: ReadonlyArray<(typeof WORKER_ACCEPTED_FRAMES)[number]>
}

/**
 * A claimed job, ready for the worker to dispatch.  The DO has already
 * run the same atomic CAS the old `/claim` route did; this is the
 * authoritative "you own this job now" signal.
 */
type WorkerOfferFrame = {
  readonly type: 'offer'
  readonly claim: JobClaimResponse
}

/** Optional ack for heartbeat — useful for round-trip latency probes. */
type WorkerHeartbeatAckFrame = {
  readonly type: 'heartbeatAck'
}

/** Confirmation that a `completeJson` was accepted + persisted. */
type WorkerCompleteAckFrame = {
  readonly type: 'completeAck'
  readonly jobId: string
}

/** Confirmation that a `fail` was accepted + persisted. */
type WorkerFailAckFrame = {
  readonly type: 'failAck'
  readonly jobId: string
}

/** Codes attached to fatal `error` frames + their matching close codes. */
export type WorkerErrorCode =
  | 'auth_failed'
  | 'protocol_violation'
  | 'duplicate_worker'
  | 'worker_deleted'
  | 'internal_error'

/**
 * Fatal error from the server.  The DO will close the WebSocket with a
 * matching numeric close code immediately after sending this frame.
 */
type WorkerErrorFrame = {
  readonly type: 'error'
  readonly code: WorkerErrorCode
  readonly message: string
}

export type WorkerOutbound =
  | WorkerWelcomeFrame
  | WorkerOfferFrame
  | WorkerHeartbeatAckFrame
  | WorkerCompleteAckFrame
  | WorkerFailAckFrame
  | WorkerErrorFrame

// ---------------------------------------------------------------------------
// WebSocket close codes
//
// Private-use codes (4000–4999, RFC 6455 §7.4.2) are paired 1:1 with the
// `WorkerErrorCode` strings above so operators see the same code in the
// browser DevTools network panel and in `workerLogs`.
// ---------------------------------------------------------------------------

export const WS_CLOSE_NORMAL = 1000 as const
export const WS_CLOSE_AUTH_FAILED = 4001 as const
export const WS_CLOSE_PROTOCOL_VIOLATION = 4002 as const
export const WS_CLOSE_DUPLICATE_WORKER = 4003 as const
export const WS_CLOSE_WORKER_DELETED = 4004 as const

export type WsCloseCode =
  | typeof WS_CLOSE_NORMAL
  | typeof WS_CLOSE_AUTH_FAILED
  | typeof WS_CLOSE_PROTOCOL_VIOLATION
  | typeof WS_CLOSE_DUPLICATE_WORKER
  | typeof WS_CLOSE_WORKER_DELETED

/** Maps `WorkerErrorCode` → its matching numeric close code. */
export const closeCodeForError: Readonly<Record<WorkerErrorCode, WsCloseCode>> = {
  auth_failed: WS_CLOSE_AUTH_FAILED,
  protocol_violation: WS_CLOSE_PROTOCOL_VIOLATION,
  duplicate_worker: WS_CLOSE_DUPLICATE_WORKER,
  worker_deleted: WS_CLOSE_WORKER_DELETED,
  internal_error: WS_CLOSE_NORMAL,
}
