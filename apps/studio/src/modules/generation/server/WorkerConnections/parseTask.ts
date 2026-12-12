/**
 * Parse the JSON-encoded `task` column off a `graphicsJobs` row into
 * a typed `WorkerTaskPayload` before shipping it on an `offer` frame.
 * Anything malformed falls back to `undefined` so the DO never
 * crashes mid-offer over a stray legacy row.
 */
import type { WorkerTaskPayload } from '../../../../shared'
import { decodeWorkerTaskPayload } from '../../../../shared/types/workerDecoders'

export function parseTaskJson(raw: string | null | undefined): WorkerTaskPayload | undefined {
  if (raw == null || raw === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  const decoded = decodeWorkerTaskPayload(parsed)
  return decoded.ok ? decoded.value : undefined
}
