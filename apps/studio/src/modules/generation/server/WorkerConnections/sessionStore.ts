import type { WorkerCapabilities } from '../../../../shared'
/**
 * In-memory session state owned by the `WorkerConnections` Durable
 * Object plus the serde glue for persisting the same state into the
 * WebSocket attachment so the DO recovers after hibernation wake-up.
 *
 * The store is intentionally tiny: it owns the `workerId → record`
 * map and exposes lookup / mutation helpers.  Higher-level decisions
 * (offers, claims, releases) live in `candidateSelection.ts` and the
 * orchestrator.
 */
import { isPlainObject } from '../../../../shared/kernel'
import type { LiveStatus, PersistedHeartbeat } from './liveness'
import { MemoryShortages } from './memoryShortages'
import { ModelRefusals } from './modelRefusals'
import { ModelStay } from './modelStay'

/**
 * Snapshot of the job a session currently owns.  Tracked server-side so
 * the orchestrator never has to trust the worker's claim about jobId.
 */
export type CurrentJob = {
  readonly jobId: string
  readonly gameId: string
  /** Attempts BEFORE this claim; used to compute retry vs fail on release. */
  readonly attempts: number
  /** The job's model, remembered when the worker refuses it (`model_switched_off`). */
  readonly model?: string
}

/**
 * Live session record kept in the orchestrator's in-memory map.
 * Always paired with a live `WebSocket` reference.
 */
export type SessionRecord = {
  readonly workerId: string
  readonly ws: WebSocket
  capabilities: WorkerCapabilities
  currentJob: CurrentJob | null
  /** `Date.now()` at WS upgrade time. */
  readonly connectedAt: number
  /** `Date.now()` of the latest heartbeat we accepted from this worker. */
  lastHeartbeatAt: number
  /** True once a valid `hello` has been received. */
  authenticated: boolean
  /** What the session last wrote to its worker row; absent until its first write. */
  persisted?: PersistedHeartbeat
  /** `Date.now()` of the session's latest offer; absent until its first. Round robin goes by it. */
  lastOfferedAt?: number
  /**
   * The studio holds this worker (migration 0062): it keeps its connection, finishes the job it
   * already holds, and is offered nothing new. Distinct from the worker-reported `autoEnabled`.
   */
  paused: boolean
  /** Every stale claim of an older session is settled (worker-pool.md, "Stale claims"). */
  claimsSettled?: boolean
  /**
   * Idle heartbeats in a row while the session holds an offer older than `HELD_OFFER_GRACE_MS`
   * (worker-pool.md, "A slot the worker no longer holds"); the second releases it. In memory only.
   */
  idleWhileHolding?: number
  /** The models this worker refused with `model_switched_off` (worker-pool.md, "Outcomes"). */
  refusedModels?: ModelRefusals
  /** The models this worker refused with `insufficient_memory` (the same section). */
  memoryShortages?: MemoryShortages
  /** The model it made its last jobs with (worker-pool.md, "A machine stays with its model"). */
  modelStay?: ModelStay
}

/**
 * What we serialise into the WebSocket attachment.  Same shape as
 * `SessionRecord` minus the live `ws` reference.
 */
export type SessionAttachment = {
  readonly workerId: string
  readonly capabilities: WorkerCapabilities
  readonly currentJob: CurrentJob | null
  readonly connectedAt: number
  readonly lastHeartbeatAt: number
  readonly authenticated: boolean
  readonly persisted?: PersistedHeartbeat
  readonly lastOfferedAt?: number
  /** Absent on attachments written before migration 0062; those workers are running. */
  readonly paused?: boolean
  readonly claimsSettled?: boolean
  readonly refusedModels?: ModelRefusals
  readonly memoryShortages?: MemoryShortages
  readonly modelStay?: ModelStay
}

function isCurrentJob(value: unknown): value is CurrentJob {
  if (!isPlainObject(value)) return false
  const o = value
  return (
    typeof o.jobId === 'string' && typeof o.gameId === 'string' && typeof o.attempts === 'number'
  )
}

const LIVE_STATUSES: ReadonlySet<unknown> = new Set<LiveStatus>(['online', 'idle', 'offline'])

function isPersistedHeartbeat(value: unknown): value is PersistedHeartbeat {
  if (!isPlainObject(value)) return false
  const o = value
  return (
    typeof o.at === 'number' && typeof o.fingerprint === 'string' && LIVE_STATUSES.has(o.status)
  )
}

function isSessionAttachment(value: unknown): value is SessionAttachment {
  if (!isPlainObject(value)) return false
  const o = value
  if (typeof o.workerId !== 'string' || o.workerId.length === 0) return false
  if (!isPlainObject(o.capabilities)) return false
  if (typeof o.connectedAt !== 'number') return false
  if (typeof o.lastHeartbeatAt !== 'number') return false
  if (typeof o.authenticated !== 'boolean') return false
  // Attachments written before migration 0062 have no `paused`; they default to running.
  if (o.paused !== undefined && typeof o.paused !== 'boolean') return false
  // currentJob may be null or a CurrentJob.
  if (o.currentJob !== null && !isCurrentJob(o.currentJob)) return false
  return true
}

export class SessionStore {
  private readonly map = new Map<string, SessionRecord>()

  size(): number {
    return this.map.size
  }

  get(workerId: string): SessionRecord | undefined {
    return this.map.get(workerId)
  }

  /** Walks every record; intentionally O(n) since the count is tiny. */
  findByWs(ws: WebSocket): SessionRecord | undefined {
    for (const record of this.map.values()) {
      if (record.ws === ws) return record
    }
    return undefined
  }

  list(): SessionRecord[] {
    return [...this.map.values()]
  }

  /** Authenticated sessions (busy or idle). */
  listEligible(): SessionRecord[] {
    return this.list().filter((r) => r.authenticated)
  }

  /**
   * Insert or replace a record, persisting the attachment to the
   * underlying WebSocket so hibernation wake-up can rebuild state.
   */
  upsert(record: SessionRecord): void {
    this.map.set(record.workerId, record)
    record.ws.serializeAttachment({
      workerId: record.workerId,
      capabilities: record.capabilities,
      currentJob: record.currentJob,
      connectedAt: record.connectedAt,
      lastHeartbeatAt: record.lastHeartbeatAt,
      authenticated: record.authenticated,
      ...(record.persisted ? { persisted: record.persisted } : {}),
      ...(record.lastOfferedAt === undefined ? {} : { lastOfferedAt: record.lastOfferedAt }),
      paused: record.paused,
      ...(record.claimsSettled ? { claimsSettled: true } : {}),
      ...(record.refusedModels ? { refusedModels: record.refusedModels } : {}),
      ...(record.memoryShortages ? { memoryShortages: record.memoryShortages } : {}),
      ...(record.modelStay ? { modelStay: record.modelStay } : {}),
    } satisfies SessionAttachment)
  }

  remove(workerId: string): boolean {
    return this.map.delete(workerId)
  }
}

/**
 * Rebuild a `SessionStore` from a snapshot of live WebSockets returned
 * by `ctx.getWebSockets()` after the DO wakes from hibernation.
 * Sockets without a (well-formed) attachment are silently dropped.
 */
export function rebuildSessions(webSockets: readonly WebSocket[]): SessionStore {
  const store = new SessionStore()
  for (const ws of webSockets) {
    const attachment: unknown = ws.deserializeAttachment()
    if (!isSessionAttachment(attachment)) continue
    store.upsert({
      workerId: attachment.workerId,
      ws,
      capabilities: attachment.capabilities,
      currentJob: attachment.currentJob,
      connectedAt: attachment.connectedAt,
      lastHeartbeatAt: attachment.lastHeartbeatAt,
      authenticated: attachment.authenticated,
      ...(isPersistedHeartbeat(attachment.persisted) ? { persisted: attachment.persisted } : {}),
      ...(typeof attachment.lastOfferedAt === 'number'
        ? { lastOfferedAt: attachment.lastOfferedAt }
        : {}),
      paused: attachment.paused === true,
      ...(attachment.claimsSettled === true ? { claimsSettled: true } : {}),
      ...(ModelRefusals.isWellFormed(attachment.refusedModels)
        ? { refusedModels: attachment.refusedModels }
        : {}),
      ...(MemoryShortages.isWellFormed(attachment.memoryShortages)
        ? { memoryShortages: attachment.memoryShortages }
        : {}),
      ...(ModelStay.isWellFormed(attachment.modelStay) ? { modelStay: attachment.modelStay } : {}),
    })
  }
  return store
}

export function emptyCapabilities(_workerId: string): WorkerCapabilities {
  return {
    machineName: '',
    username: '',
    agentVersion: '',
    engine: 'synthetic',
    vramTotalGb: 0,
    vramThresholdGb: 0,
    autoEnabled: false,
    autoStart: false,
    supportedModels: [],
  }
}
