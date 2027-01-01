/**
 * Wire-format types for the pull-based studio worker pipeline.
 *
 * The studio API exposes a small queue of generation jobs.  A locally
 * installed Rust binary (the "studio worker") authenticates, heartbeats,
 * claims jobs whose declared VRAM fits its threshold, runs them, and posts
 * results back.  These types are the shared contract between the
 * Cloudflare Worker (API), the Rust worker (CLI), and the React UI.
 */
import { isOneOf } from '../kernel'
import type { AudioJudgeTask } from './audioJudge'
import type { JobProgress } from './jobProgress'
import type { WorkerModelConvertTaskPayload } from './modelConversion'
import type { WorkerMusicTaskPayload } from './music'
import type { WorkerSoundTaskPayload } from './sound'
import type { TaskInputs } from './taskInputs'

/** Status of a generation job in the queue. */
export type JobQueueStatus =
  | 'pending' /* needs human action before workers can see it */
  | 'queued' /* visible to workers, waiting to be claimed */
  | 'claimed' /* claimed by a worker; generating until it completes or fails */
  | 'done'
  | 'failed'

/** Status of a registered worker. */
type WorkerStatus = 'online' | 'idle' | 'offline' | 'disabled'

/** Whether the person at a worker's machine is using it, from the OS input idle time. */
type WorkerUserPresence = 'idle' | 'active'

/** The task kinds a worker can dispatch.  Mirrors `TaskKind` on the Rust side. */
export const WORKER_TASK_KINDS = [
  'image',
  'llm',
  'audio_stt',
  'audio_tts',
  'video',
  'mesh',
  'svg',
  'model_convert',
  'sound',
  'music',
  'audio_judge',
] as const

/** A task kind a worker can dispatch. */
export type WorkerTaskKind = (typeof WORKER_TASK_KINDS)[number]

/** Threshold + identity info a worker reports on every heartbeat. */
export type WorkerCapabilities = {
  readonly machineName: string
  readonly username: string
  readonly agentVersion: string
  /**
   * Engine identifier.  Free-form because the worker can ship new
   * engines without coordinating a TS type change — the studio only
   * uses it for the dashboard label.
   */
  readonly engine: string
  /** Physical VRAM, in GB, as detected by the worker.  0 when unknown. */
  readonly vramTotalGb: number
  /** Max VRAM the operator allows a single claim to consume, in GB. */
  readonly vramThresholdGb: number
  /** Operator toggle: should this worker pick up new jobs? */
  readonly autoEnabled: boolean
  /** Operator toggle: launch on boot. */
  readonly autoStart: boolean
  /** It updates itself from its release feed; absent when an older worker does not say. */
  readonly autoUpdate?: boolean
  /** Its tray UI starts minimised; absent when an older worker does not say. */
  readonly startMinimised?: boolean
  /** Whether the person at the machine is using it; absent when an older worker does not say. */
  readonly userPresence?: WorkerUserPresence
  /** Experimental: take work only while the person is not using the machine. */
  readonly onlyWhenIdle?: boolean
  /**
   * Other work on the machine holds its GPU, so it would turn every job down
   * (worker-pool.md, "A worker whose GPU is held"); absent when an older worker does not say.
   */
  readonly gpuHeldByOthers?: boolean
  /** The computer it runs on, the same across reinstalls (worker-pool.md#machine-id); absent when unknown. */
  readonly machineId?: string
  /**
   * Legacy flat list of supported model names.  Kept for backward
   * compat with old dashboards; the claim filter no longer reads it
   * (kind + modelSource is the source of truth).
   */
  readonly supportedModels: readonly string[]
  /**
   * Task kinds this worker can dispatch.  The studio's claim filter
   * offers a job iff its `kind` is in this list — model-name
   * filtering is delegated to the `modelSource` the studio attaches
   * to the offer.
   */
  readonly taskKinds?: readonly WorkerTaskKind[]
  /**
   * The model-source engines an offer can route to on this worker. When present, the claim filter
   * also requires the job's `modelSource.engine` here: a kind a worker advertises through its
   * synthetic engine is no promise it can run the real engine. Absent on older workers.
   */
  readonly modelEngines?: readonly string[]
  /**
   * The optional inputs of each kind this worker reads, by their wire names. An older worker
   * ignores such an input without a word, so a job that has one goes only to a worker naming it.
   */
  readonly taskInputs?: TaskInputs
}

/** Public view of a worker (no auth tokens). */
export type WorkerView = WorkerCapabilities & {
  readonly id: string
  readonly status: WorkerStatus
  readonly lastHeartbeatAt: string | null
  /** Why the studio holds it; absent while it is not held, null for a hold without one. */
  readonly pauseReason?: string | null
  /** The label of the actor that held it; absent while it is not held. */
  readonly pausedBy?: string | null
  /** The member whose machine it is, once the studio's owner said so (worker-pool.md, Shared machines). */
  readonly ownerUid?: string
  /** The machine it may lend its processor to, once the studio's owner said so (worker-pool.md, Lending). */
  readonly mayLendTo?: string
  readonly registeredAt: string
  readonly currentJobId: string | null
  /** Seconds since last heartbeat — null if never seen. */
  readonly freshnessSeconds: number | null
  /**
   * The studio holds this worker from the dashboard (`PATCH /workers/:id`): it keeps its
   * registration and connection, finishes the job it already holds and is offered nothing new.
   * Separate from the worker's own `autoEnabled`, which the worker reports (worker-pool.md).
   */
  readonly paused?: boolean
  /** When the studio paused it (ISO), for the worker list. */
  readonly pausedAt?: string | null
}

/** Per-job descriptor for the queue and UI. */
export type QueueJobView = {
  readonly id: string
  readonly gameId: string
  readonly assetName: string
  readonly ext: string
  readonly name: string
  readonly categories: Record<string, string>
  readonly model: string
  readonly vramGbEstimate: number
  readonly status: JobQueueStatus
  readonly attempts: number
  readonly claimedBy: string | null
  readonly claimedAt: string | null
  readonly startedAt: string | null
  readonly completedAt: string | null
  readonly lastError: string | null
  readonly prompt: string | null
  readonly generatedAt: string | null
}

/** What a machine is called that another one runs for, and what that run ended with. */
export type LentTo = { readonly to: string; readonly exitCode: number | null }

/**
 * Raw queue row for the studio-wide jobs overview. Unlike `QueueJobView` this is read straight from
 * the `graphicsJobs` table across every project (ad-hoc jobs included), not reconstructed
 * from a game's manifest job descriptors.
 */
export type GlobalJobView = {
  readonly id: string
  /** Another member's private job: it shows that a machine is busy, without its words, its id or its file. */
  readonly isPrivate: boolean
  readonly gameId: string
  readonly kind: string
  readonly model: string | null
  readonly vramGbEstimate: number
  readonly status: JobQueueStatus
  readonly attempts: number
  /** When a queued job that ran out of attempts is tried again (generation-queue.md, "Trying again"). */
  readonly retryAt: string | null
  readonly claimedBy: string | null
  /** The machine that last took it; kept when an attempt fails, which clears `claimedBy`. */
  readonly lastWorkerId: string | null
  readonly claimedAt: string | null
  readonly startedAt: string | null
  readonly completedAt: string | null
  readonly updatedAt: string | null
  readonly lastError: string | null
  readonly prompt: string | null
  /** The stage its worker last named, while it is claimed (generation-queue.md, "A job's stage"). */
  readonly progress: JobProgress | null
  /** Where a finished job's file downloads from, when it has one anybody may read. */
  readonly resultPath: string | null
  /** When a failed job was marked resolved (generation-queue.md, "Resolved failures"). */
  readonly resolvedAt: string | null
  readonly resolvedBy: string | null
  readonly resolution: string | null
  /** For a run that its machine lends to another (worker-pool.md, "Lent runs"); null for a job of the queue. */
  readonly lent: LentTo | null
}

/** How many jobs of one project are in one state and were last taken by one machine (`GET /jobs/counts`). */
export type JobCount = {
  readonly gameId: string
  readonly status: JobQueueStatus
  readonly lastWorkerId: string | null
  readonly jobs: number
}

// ---------------------------------------------------------------------------
// Auto-register wire format (replaces the old bootstrap-token flow).
//
// The worker auto-registers on first launch: POSTs the request with a
// SHA-256 hash of a locally-generated 256-bit registration_secret, gets
// a requestId back, and polls until the operator approves or rejects
// from the studio dashboard.
// ---------------------------------------------------------------------------

export type AutoRegisterRequest = {
  readonly installId: string
  readonly registrationSecretHash: string
  readonly label?: string
  readonly capabilities: WorkerCapabilities
  readonly userAgent: string
}

export type AutoRegisterRequestResponse = {
  readonly requestId: string
  readonly status: 'pending'
}

export type RegisterStatus =
  | { readonly status: 'pending' }
  | { readonly status: 'approved'; readonly workerId: string; readonly authToken: string }
  | { readonly status: 'rejected'; readonly reason: string }

/** Where a registration request stands: waiting for an operator, or decided. */
export const PENDING_WORKER_STATUSES = ['pending', 'approved', 'rejected'] as const
type PendingWorkerStatus = (typeof PENDING_WORKER_STATUSES)[number]

/** Operator-facing row in the Pending Workers panel. */
export type PendingWorkerView = {
  readonly id: string
  readonly installId: string
  readonly machineName: string
  readonly username: string
  readonly label: string | null
  readonly agentVersion: string
  readonly engine: string
  readonly vramTotalGb: number
  readonly vramThresholdGb: number
  readonly supportedModels: readonly string[]
  readonly sourceIp: string
  readonly userAgent: string
  readonly status: PendingWorkerStatus
  readonly requestedAt: string
  readonly decidedAt: string | null
  readonly decidedBy: string | null
  readonly rejectionReason: string | null
  /** The requesting machine, when it said (worker-pool.md#machine-id). */
  readonly machineId: string | null
  /** What the studio-worker on that computer shows while it waits, for the owner to compare. */
  readonly code: string
  /** Whether a studio-worker of the version it says it runs shows that code. */
  readonly showsCode: boolean
  /** The town and country it asked from; null where that is not known. */
  readonly askedFrom: string | null
  /** Registered workers whose name it gives as its own. */
  readonly sameNameAs: readonly { readonly id: string; readonly machineName: string }[]
  /** Registered workers on the same machine, by the asker's own word: a reinstall, or a pretence of one. */
  readonly sameMachineAs: readonly { readonly id: string; readonly machineName: string }[]
}

/**
 * The jobs a worker, and every worker on its machine, completed for the studio, per kind; `since`
 * is the earliest UTC day counted and `days` the past year's, each per kind
 * (worker-pool.md#contribution).
 */
export type WorkerContribution = {
  readonly total: Readonly<Record<string, number>>
  readonly since: string | null
  readonly days: Readonly<Record<string, Readonly<Record<string, number>>>>
}

/** A single chat message)| null
}

/** A single chat message in an LLM exchange. */
type WorkerChatMessage = {
  readonly role: string
  readonly content: string
}

/** Image task — every field except `prompt` is optional. */
export type WorkerImageTaskPayload = {
  readonly kind: 'image'
  readonly prompt: string
  readonly negativePrompt?: string
  readonly initImageUrl?: string
  /** Inpainting: absolute URL of a black/white mask; white = region to change. */
  readonly maskUrl?: string
  /**
   * Instruction-edit reference image (Qwen-Image-Edit / Flux Kontext). When set, the worker runs
   * `sd-cli -r <ref>` (reference mode) instead of the `--init-img`/`--mask` img2img path: the model
   * regenerates the whole image from the reference per the prompt; per-region clipping happens in
   * the studio composite. Mutually exclusive with `initImageUrl` on the worker side.
   */
  readonly refImageUrl?: string
  readonly denoise?: number
  readonly cfgScale?: number
  readonly samplingMethod?: string
  readonly seed?: number
  readonly width?: number
  readonly height?: number
  readonly steps?: number
  readonly ext?: string
  /** The model's parameters, passed to `sd-cli` as flags (`ModelParameters.options`); a key wins over a field above. */
  readonly options?: Readonly<Record<string, unknown>>
}

/** LLM chat-completion task. */
type WorkerLlmTaskPayload = {
  readonly kind: 'llm'
  readonly messages: readonly WorkerChatMessage[]
  readonly system?: string
  readonly temperature?: number
  readonly topP?: number
  readonly maxTokens?: number
  readonly stop?: readonly string[]
  readonly jsonSchema?: Record<string, unknown>
  readonly tools?: readonly Record<string, unknown>[]
  readonly reasoning?: 'low' | 'medium' | 'high'
  /**
   * Absolute URLs of pictures the model reads with the last user message, in order (capability
   * `images`; a vision model only). A worker that cannot read them must refuse the task.
   */
  readonly images?: readonly string[]
}

/** Speech-to-text task. */
type WorkerAudioSttTaskPayload = {
  readonly kind: 'audio_stt'
  readonly inputUrl: string
  readonly language?: string
  readonly translate?: boolean
  readonly prompt?: string
  readonly vad?: boolean
  readonly timestamps?: 'segment' | 'word'
}

/** Text-to-speech task. */
type WorkerAudioTtsTaskPayload = {
  readonly kind: 'audio_tts'
  readonly text: string
  readonly voice?: string
  readonly speed?: number
  readonly language?: string
  readonly ext?: string
}

/** Video task. */
type WorkerVideoTaskPayload = {
  readonly kind: 'video'
  readonly prompt: string
  readonly negativePrompt?: string
  readonly initImageUrl?: string
  readonly seconds?: number
  readonly fps?: number
  readonly width?: number
  readonly height?: number
  readonly ext?: string
}

/**
 * Picture-to-3D task (a `mesh` model on the worker's torch engine): the picture in, a GLB out.
 * Mirrors `MeshParams` on the Rust side.
 */
type WorkerMeshTaskPayload = {
  readonly kind: 'mesh'
  /** Absolute URL of the picture (the run-input route while the job is in flight). */
  readonly imageUrl: string
  readonly seed?: number
  readonly ext?: 'glb'
  /** A chained model's parameters, by key (`ModelParameters.options`); a model that is one run takes none. */
  readonly options?: Readonly<Record<string, unknown>>
}

/**
 * Picture-to-SVG task (an `svg` model on the worker's torch engine): the picture in, a passive drawing out
 * (playground.md, "SVG"). Mirrors `SvgParams` on the Rust side.
 */
type WorkerSvgTaskPayload = {
  readonly kind: 'svg'
  /** Absolute URL of the picture (the run-input route while the job is in flight). */
  readonly imageUrl: string
  /** Sampling temperature, 0 to 1; greedy when absent. */
  readonly temperature?: number
  readonly ext?: 'svg'
}

/**
 * Per-kind structured task payload that the worker can deserialise.
 * Discriminated by `kind` so a single `switch` covers every case.
 */
export type WorkerTaskPayload =
  | WorkerImageTaskPayload
  | WorkerLlmTaskPayload
  | WorkerAudioSttTaskPayload
  | WorkerAudioTtsTaskPayload
  | WorkerVideoTaskPayload
  | WorkerMeshTaskPayload
  | WorkerSvgTaskPayload
  | WorkerModelConvertTaskPayload
  | WorkerSoundTaskPayload
  | WorkerMusicTaskPayload
  | AudioJudgeTask

/**
 * Body of an `offer` frame on the WebSocket worker channel.  The DO
 * pre-claims the job in D1 and pushes this payload to the chosen
 * worker; the worker then either `accept`s or `reject`s.
 */
/**
 * One file the worker has to download (or have cached) before it can
 * dispatch a job.  Mirrors `ModelFile` on the studio side.  Roles map
 * onto sd-cpp / llama-cpp CLI flags.
 */
export type WorkerModelFile = {
  readonly role:
    | 'diffusion-model'
    | 'text-encoder'
    | 'text-encoder-vision'
    /** FLUX.1's CLIP-L encoder (`--clip_l`). */
    | 'text-encoder-clip-l'
    /** FLUX.1's T5-XXL encoder (`--t5xxl`). */
    | 'text-encoder-t5xxl'
    | 'vae'
    | 'lora'
    | 'model'
    /** A sound model's vocabulary (sa3-cpp). */
    | 'tokenizer'
    /** A sound model's conditioner, which reads the words and the length (sa3-cpp). */
    | 'conditioner'
  readonly url: string
  readonly filename: string
  readonly approxBytes?: number
  /**
   * Hex sha256 of the file's bytes.  When present the worker verifies
   * the downloaded body against it before committing the file to its
   * cache; absent means Content-Length is the only integrity check.
   */
  readonly sha256?: string
}

/** The torch engine's pipelines, one per mesh, svg or image model (studio-worker `docs/engines/torch.md`). */
export const TORCH_PIPELINES = [
  'pixal3d',
  'trellis2',
  'hunyuan3d',
  'trellis2_ultrashape',
  'unlimited_svg',
  'ideogram46',
] as const
export type TorchPipeline = (typeof TORCH_PIPELINES)[number]

export const isTorchPipeline = (value: unknown): value is TorchPipeline =>
  isOneOf(TORCH_PIPELINES, value)

/**
 * A judge's pipeline (audio-judges.md): the worker names it, and the studio knows it by its ending, so that another
 * judge is a row of the registry and no release of the studio.
 */
export type JudgePipeline = `${string}_judge`

export const isJudgePipeline = (value: unknown): value is JudgePipeline =>
  typeof value === 'string' && /^[a-z0-9_]{1,60}_judge$/.test(value)

/** The kind each torch pipeline makes: a model of another kind on it is refused (models-and-profiles.md). */
export const TORCH_PIPELINE_KINDS: Readonly<Record<TorchPipeline, 'mesh' | 'svg' | 'image'>> = {
  pixal3d: 'mesh',
  trellis2: 'mesh',
  hunyuan3d: 'mesh',
  trellis2_ultrashape: 'mesh',
  unlimited_svg: 'svg',
  ideogram46: 'image',
}

/** Default CLI args the worker hands to its inference engine. */
export type WorkerModelCliDefaults = {
  readonly cfgScale: number
  readonly steps: number
  readonly width: number
  readonly height: number
  readonly samplingMethod?: string
  /** `--flow-shift` for Flow models (SD3.x / WAN / Qwen-Image). */
  readonly flowShift?: number
  /** Qwen-Image zero-cond-t (`--model-args qwen_image_zero_cond_t=true`), required for edit quality. */
  readonly zeroCondT?: boolean
  /** `--offload-to-cpu` — keep weights in RAM so a large model fits a smaller card. */
  readonly offloadToCpu?: boolean
  /** `--mmap` — memory-map the weights so offloaded models stream without a RAM copy. */
  readonly mmap?: boolean
  /** `--max-vram <GiB>` — device budget, so a large model shares the card with other tenants. */
  readonly maxVramGib?: number
  /**
   * Seconds a worker keeps an image model loaded after a job, so the next picture skips loading
   * it (docs/specs/015-studio/worker-pool.md#warm-models). Absent: every job loads the model.
   */
  readonly keepWarmSeconds?: number
  /** A chat model's context window, in tokens (llama-cpp). */
  readonly contextSize?: number
  /** Chat-template variables for every request, such as `{ enable_thinking: false }` (llama-cpp). */
  readonly chatTemplateKwargs?: Readonly<Record<string, unknown>>
  /** A torch model's pipeline (`TORCH_PIPELINES`); required for `torch`. */
  readonly pipeline?: TorchPipeline | JudgePipeline
  /** A torch pipeline's resolution (Pixal3D and TRELLIS.2: the cascade's 512, 1024 or 1536). */
  readonly resolution?: number
  /** Keep a torch pipeline's stages on the CPU until each runs. */
  readonly lowVram?: boolean
  /** Triangles in a mesh model's GLB (the worker's 40 000 when absent). */
  readonly decimationTarget?: number
  /** Texture pixels per side in a mesh model's GLB (the worker's 1024 when absent). */
  readonly textureSize?: number
  /** The longest sound or song a model makes, in seconds; required for `sa3-cpp` and `ace-music`. */
  readonly maxSeconds?: number
}

/**
 * Everything the worker needs to actually serve a job: which engine to
 * invoke, which files to download, what CLI defaults to use.  Sent on
 * every `offer` frame.  Absent on legacy rows (worker falls back to
 * its built-in dispatch, which is synthetic-only).
 */
export type WorkerModelSource = {
  readonly engine:
    | 'sd-cpp'
    | 'llama-cpp'
    | 'onnx'
    | 'torch'
    | 'convert'
    | 'sa3-cpp'
    | 'ace-music'
    | 'synthetic'
  readonly files: readonly WorkerModelFile[]
  readonly cliDefaults: WorkerModelCliDefaults
}

/**
 * Body of an `offer` frame on the WS channel.
 *
 * `task` and `modelSource` are populated by the orchestrator from the
 * `(profile, model, per-game overrides)` triple at offer time.  Both
 * are required: the worker refuses any offer that lacks either with a
 * fatal `protocol_violation`.  No legacy `prompt + ext` top-level
 * shadow fields — those values live inside `task` only.
 */
export type JobClaimResponse = {
  readonly jobId: string
  readonly gameId: string
  readonly assetName: string
  readonly model: string
  readonly vramGbEstimate: number
  readonly task: WorkerTaskPayload
  readonly modelSource: WorkerModelSource
}

/** Single log entry streamed from worker → API → LogViewer. */
export type WorkerLogEntry = {
  readonly ts: string
  readonly level: 'debug' | 'info' | 'warn' | 'error'
  readonly category: string
  readonly message: string
  readonly jobId?: string
}

/** Catalogue entry describing a model the studio knows how to generate with. */
