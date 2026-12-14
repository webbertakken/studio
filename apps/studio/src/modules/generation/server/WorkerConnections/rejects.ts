/**
 * How the studio reads a worker's `reject` (worker-pool.md, "Outcomes"): transient, so the job is queued
 * again with no attempt counted, or the job's own failure.
 */
import type { WorkerRejectCode } from '../../../../shared'

/** Structured codes that mean "temporarily unavailable, requeue without an attempt". */
const TRANSIENT_REJECT_CODES: ReadonlySet<WorkerRejectCode> = new Set([
  'busy',
  'paused',
  'insufficient_memory',
  'model_switched_off',
])

/**
 * A reject the worker sends because it is temporarily unavailable (busy with another job, paused by
 * the operator, or the job does not fit next to the models it has loaded), as opposed to a permanent "I cannot run this" reject. Transient rejects requeue
 * the job without counting an attempt; see `onReject`.
 *
 * Modern workers send a structured `code` (see `WorkerRejectCode`); the regex on the free-text
 * reason remains as a fallback for workers that pre-date the code field. Matches the worker's wire
 * shape in `studio-worker/src/ws/{types,session}.rs`.
 */
export function isTransientReject(reason: string, code?: WorkerRejectCode): boolean {
  if (code !== undefined) return TRANSIENT_REJECT_CODES.has(code)
  return /in-flight job|already busy|paused by operator/i.test(reason)
}
