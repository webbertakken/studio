/**
 * The queue answers the graphics UI polls (`/jobs`, `/stats`), read through decoders so a
 * misshapen answer is refused where it arrives instead of drawn as a shape it is not.
 */
import { Codec, type Decoder } from '../kernel'
import { JobProgress } from './jobProgress'
import type { QueueStats } from './queueStats'
import type { GlobalJobView, JobCount, JobQueueStatus, QueueJobView } from './worker'

const JOB_QUEUE_STATUSES = [
  'pending',
  'queued',
  'claimed',
  'done',
  'failed',
] as const satisfies ReadonlyArray<JobQueueStatus>

const nullableText = Codec.nullable(Codec.string)

const decodeQueueJobView: Decoder<QueueJobView> = Codec.object({
  id: Codec.string,
  gameId: Codec.string,
  assetName: Codec.string,
  ext: Codec.string,
  name: Codec.string,
  categories: Codec.record(Codec.string),
  model: Codec.string,
  vramGbEstimate: Codec.number,
  status: Codec.oneOf(JOB_QUEUE_STATUSES),
  attempts: Codec.number,
  claimedBy: nullableText,
  claimedAt: nullableText,
  startedAt: nullableText,
  completedAt: nullableText,
  lastError: nullableText,
  prompt: nullableText,
  generatedAt: nullableText,
})

/** `GET /jobs`: the game's queue; an answer without a list holds none. */
export const decodeQueueJobs: Decoder<{ readonly jobs?: QueueJobView[] }> = Codec.object({
  jobs: Codec.optional(Codec.array(decodeQueueJobView)),
})

/** `GET /stats`: the count of jobs per status, and their total. */
export const decodeQueueStats: Decoder<QueueStats> = Codec.object({
  total: Codec.number,
  pending: Codec.number,
  queued: Codec.number,
  claimed: Codec.number,
  done: Codec.number,
  failed: Codec.number,
})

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
