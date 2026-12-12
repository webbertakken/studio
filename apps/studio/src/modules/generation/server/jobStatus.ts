import { memberOf } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import type { JobQueueStatus } from '../../../shared/types/worker'

const JOB_QUEUE_STATUSES = [
  'pending',
  'queued',
  'claimed',
  'done',
  'failed',
] as const satisfies ReadonlyArray<JobQueueStatus>

/**
 * A stored job's status. `running`, which older builds wrote for a claimed job that had started,
 * reads as `claimed`; any other unknown status reads as `pending` (it needs a person), logged once.
 */
export function jobStatusOf(stored: string): JobQueueStatus {
  const known = memberOf(JOB_QUEUE_STATUSES, stored)
  if (known !== null) return known
  if (stored === 'running') return 'claimed'
  telemetry.degraded(
    'queue',
    'A stored job status this build does not know reads as pending',
    { stored },
    { once: `jobStatus:${stored}` },
  )
  return 'pending'
}
