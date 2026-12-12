/**
 * Worker liveness (docs/specs/015-studio/worker-pool.md#liveness): a session's status comes from
 * its in-memory heartbeats, and the worker row is written only when something worth keeping changed.
 */
import type { WorkerCapabilities } from '../../../../shared'

/** A session without a job is `idle` once its last heartbeat is older than this. */
export const IDLE_AFTER_MS = 10_000
/** A session is `offline` (and swept) once its last heartbeat is older than this. */
export const STALE_AFTER_MS = 30_000
/** An unchanged session writes its row at most this often, so `lastHeartbeatAt` keeps a history. */
export const HEARTBEAT_PERSIST_INTERVAL_MS = 10 * 60_000

export type LiveStatus = 'online' | 'idle' | 'offline'

/** What a session last wrote to its worker row. */
export type PersistedHeartbeat = {
  /** `Date.now()` of the write. */
  readonly at: number
  /** `heartbeatFingerprint` of what was written. */
  readonly fingerprint: string
  /** The session's status when it was written. */
  readonly status: LiveStatus
}

/** One connected, authenticated worker as the Durable Object knows it. */
export type LiveWorker = {
  readonly workerId: string
  readonly capabilities: WorkerCapabilities
  /** `Date.now()` of its latest heartbeat. */
  readonly lastHeartbeatAt: number
  /** The job the server tracks for it. */
  readonly currentJobId: string | null
}

export function workerLiveStatus(
  lastHeartbeatAt: number,
  now: number,
  hasJob: boolean,
): LiveStatus {
  const age = now - lastHeartbeatAt
  if (age > STALE_AFTER_MS) return 'offline'
  if (!hasJob && age > IDLE_AFTER_MS) return 'idle'
  return 'online'
}

/** An optional worker setting as stored: 1, 0, or null when the worker did not say. */
const flag = (value: boolean | undefined): number | null =>
  value === undefined ? null : value ? 1 : 0

/** The worker row's columns a heartbeat writes, apart from `lastHeartbeatAt`. */
export function heartbeatColumns(capabilities: WorkerCapabilities, currentJobId: string | null) {
  return {
    machineName: capabilities.machineName,
    username: capabilities.username,
    agentVersion: capabilities.agentVersion,
    engine: capabilities.engine,
    vramTotalGb: capabilities.vramTotalGb,
    vramThresholdGb: capabilities.vramThresholdGb,
    autoEnabled: capabilities.autoEnabled ? 1 : 0,
    autoStart: capabilities.autoStart ? 1 : 0,
    autoUpdate: flag(capabilities.autoUpdate),
    startMinimised: flag(capabilities.startMinimised),
    userPresence: capabilities.userPresence ?? null,
    onlyWhenIdle: flag(capabilities.onlyWhenIdle),
    machineId: capabilities.machineId ?? null,
    supportedModels: JSON.stringify([...capabilities.supportedModels]),
    currentJobId: currentJobId ?? null,
  }
}

export function heartbeatFingerprint(
  capabilities: WorkerCapabilities,
  currentJobId: string | null,
): string {
  return JSON.stringify(heartbeatColumns(capabilities, currentJobId))
}

export function heartbeatNeedsPersist(
  persisted: PersistedHeartbeat | undefined | null,
  next: { readonly fingerprint: string; readonly status: LiveStatus },
  now: number,
): boolean {
  if (!persisted) return true
  if (persisted.fingerprint !== next.fingerprint) return true
  if (persisted.status !== next.status) return true
  return now - persisted.at >= HEARTBEAT_PERSIST_INTERVAL_MS
}
