/**
 * Read the JSON-encoded `task` column off a `graphicsJobs` row into a typed `WorkerTaskPayload` before shipping it on
 * an `offer` frame. A task that is absent is a broken row; one that is present but does not read may be a newer shape
 * this build does not know yet (a rollout under way), so the two are told apart, with the decoder's reason.
 */
import type { WorkerTaskPayload } from '../../../../shared'
import { describeDecodeFailure, Result } from '../../../../shared/kernel'
import { decodeWorkerTaskPayload } from '../../../../shared/types/workerDecoders'

export type UnreadTask =
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly reason: string }

export function readTaskJson(
  raw: string | null | undefined,
): Result<WorkerTaskPayload, UnreadTask> {
  if (raw == null || raw === '') return Result.fail({ kind: 'missing' })
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return Result.fail({ kind: 'unreadable', reason: 'not JSON' })
  }
  const decoded = decodeWorkerTaskPayload(parsed)
  return decoded.ok
    ? Result.ok(decoded.value)
    : Result.fail({ kind: 'unreadable', reason: describeDecodeFailure(decoded.violation) })
}
