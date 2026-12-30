/**
 * The messages the studio Worker sends its WorkerConnections Durable Object (`doClient.ts`), and
 * the live workers it answers, decoded where each arrives so a misshapen one is refused, not acted on.
 */
import { Codec, type Decoder } from '../../../../shared/kernel'
import { WORKER_TASK_KINDS } from '../../../../shared/types/worker'
import { decodeWorkerCapabilities } from '../../../../shared/types/workerDecoders'
import type { QueuedJob } from './candidateSelection'
import type { LiveWorker } from './liveness'

/** A job whose file a worker brought in over HTTP. */
export type CompletedJob = {
  readonly workerId: string
  readonly jobId: string
  readonly gameId: string
}

const jobCompleted: Decoder<CompletedJob> = Codec.object({
  workerId: Codec.string,
  jobId: Codec.string,
  gameId: Codec.string,
})

const jobCreated: Decoder<QueuedJob> = Codec.object({
  jobId: Codec.string,
  gameId: Codec.string,
  model: Codec.string,
  vramGbEstimate: Codec.number,
  kind: Codec.oneOf(WORKER_TASK_KINDS),
  modelSource: Codec.nullable(Codec.string),
  taskInput: Codec.optional(Codec.nullable(Codec.string)),
})

const liveWorker: Decoder<LiveWorker> = Codec.object({
  workerId: Codec.string,
  capabilities: decodeWorkerCapabilities,
  lastHeartbeatAt: Codec.number,
  currentJobId: Codec.nullable(Codec.string),
})

export const DoMessage = {
  jobCreated,
  jobCompleted,
  workerDeleted: Codec.object({ workerId: Codec.string }),
  workerPaused: Codec.object({ workerId: Codec.string, paused: Codec.optional(Codec.boolean) }),
  liveWorkers: Codec.object({ workers: Codec.array(liveWorker) }),
} as const
