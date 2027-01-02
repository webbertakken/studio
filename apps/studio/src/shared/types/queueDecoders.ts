/**
 * The queue answers the graphics UI polls (`/jobs/all`, `/jobs/counts`), read through decoders so a
 * misshapen answer is refused where it arrives instead of drawn as a shape it is not.
 */
import { Codec, type Decoder } from '../kernel'
import { JobProgress } from './jobProgress'
import type { GlobalJobView, JobCount, JobQueueStatus } from './worker'

const JOB_QUEUE_STATUSES = [
  'pending',
  'queued',
  'claimed',
  'done',
  'failed',
] as const satisfies ReadonlyArray<JobQueueStatus>

const nullableText = Codec.nullable(Codec.string)

const decodeGlobalJobView: Decoder<GlobalJobView> = Codec.object({
  id: Codec.string,
  isPrivate: Codec.boolean,
  gameId: Codec.string,
  kind: Codec.string,
  model: nullableText,
  vramGbEstimate: Codec.number,
  status: Codec.oneOf(JOB_QUEUE_STATUSES),
  attempts: Codec.number,
  retryAt: nullableText,
  claimedBy: nullableText,
  lastWorkerId: nullableText,
  claimedAt: nullableText,
  startedAt: nullableText,
  completedAt: nullableText,
  updatedAt: nullableText,
  lastError: nullableText,
  prompt: nullableText,
  progress: Codec.nullable(JobProgress.decode),
  resultPath: nullableText,
  resolvedAt: nullableText,
  resolvedBy: nullableText,
  resolution: nullableText,
  lent: Codec.nullable(Codec.object({ to: Codec.string, exitCode: Codec.nullable(Codec.number) })),
})

/** `GET /jobs/all`: every game's jobs, newest first. */
export const decodeGlobalJobs: Decoder<{ jobs: GlobalJobView[] }> = Codec.object({
  jobs: Codec.array(decodeGlobalJobView),
})

/** `GET /jobs/counts`: the whole queue counted by project, state and last machine. */
export const decodeJobCounts: Decoder<{ counts: JobCount[] }> = Codec.object({
  counts: Codec.array(
    Codec.object({
      gameId: Codec.string,
      status: Codec.oneOf(JOB_QUEUE_STATUSES),
      lastWorkerId: nullableText,
      jobs: Codec.number,
    }),
  ),
})
