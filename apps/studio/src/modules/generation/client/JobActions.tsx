import { useSettle } from '../../../client/useSettle'
// What a person can do with a run (information-architecture.md, Jobs): run a failed one again, try one that waits for its
// next try now, cancel one that waits. A refusal is said beside them.
import { Pill } from '../../../design/controls'
import type { GlobalJobView } from '../../../shared/types/worker'
import type { GenerationApi } from './generationApi'
import { nextTryWords, runStateOf } from './jobsView'

export type JobsApi = Pick<GenerationApi, 'retry' | 'cancel'>

const mayCancel = (job: GlobalJobView): boolean =>
  !job.isPrivate && (job.status === 'pending' || job.status === 'queued')

export const JobActions = ({
  job,
  api,
  onChanged,
  now,
}: {
  job: GlobalJobView
  api: JobsApi
  /** Reads again what the press changed. */
  onChanged: () => Promise<void>
  now: Date
}) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  const waitsToTry = nextTryWords(job, now) !== undefined && !job.isPrivate
  // What a machine lends runs again, if at all, where it was asked for.
  const mayRun = (runStateOf(job.status) === 'failed' && job.lent === null) || waitsToTry
  if (!mayRun && !mayCancel(job) && !refusal) return null
  return (
    <span className="job-actions">
      {mayRun ? (
        <Pill
          variant="secondary"
          disabled={busy}
          onClick={() => void settle(() => api.retry(job.id))}
        >
          {waitsToTry ? 'Try now' : 'Run again'}
        </Pill>
      ) : null}
      {mayCancel(job) ? (
        <Pill variant="quiet" disabled={busy} onClick={() => void settle(() => api.cancel(job.id))}>
          Cancel
        </Pill>
      ) : null}
      {refusal ? (
        <span className="row-refusal" role="alert">
          {refusal}
        </span>
      ) : null}
    </span>
  )
}
