/**
 * What a worker or the studio UI sends the worker routes, decoded where it arrives: a registration's
 * capabilities and a queued task's payload. Keys a newer sender adds are dropped; a missing or
 * mistyped field is refused, and the route answers 400 with its reason.
 */
import { Codec, type Decoder } from '../kernel'
import { MachineId } from '../workers/machineId'
import { decodeModelConvertTask } from './modelConversion'
import { decodeMusicTask } from './music'
import { decodeSoundTask } from './sound'
import { optionalSvgTemperature } from './svgDrawing'
import { TaskInputs } from './taskInputs'
import {
  PENDING_WORKER_STATUSES,
  WORKER_TASK_KINDS,
  type AutoRegisterRequest,
  type PendingWorkerView,
  type WorkerCapabilities,
  type WorkerTaskKind,
  type WorkerTaskPayload,
  type WorkerView,
} from './worker'

const optionalString = Codec.optional(Codec.string)
const optionalNumber = Codec.optional(Codec.number)
const optionalBoolean = Codec.optional(Codec.boolean)

/**
 * The worker ships on its own release feed, ahead of the studio: a task kind or presence this build
 * does not know reads as absent, so a newer worker still registers.
 */
const knownTaskKinds: Decoder<readonly WorkerTaskKind[]> = (value) => {
  const kinds = Codec.array(Codec.string)(value)
  return kinds.ok
    ? {
        ok: true,
        value: kinds.value.filter((kind): kind is WorkerTaskKind =>
          WORKER_TASK_KINDS.some((known) => known === kind),
        ),
      }
    : kinds
}

const knownPresence: Decoder<'idle' | 'active' | undefined> = (value) =>
  value === 'idle' || value === 'active' ? { ok: true, value } : { ok: true, value: undefined }

/** A machine id, or unknown when missing or malformed (worker-pool.md#machine-id). */
const knownMachineId: Decoder<string | undefined> = (value) => ({
  ok: true,
  value: MachineId.parse(value),
})

const capabilityFields = {
  machineName: Codec.string,
  username: Codec.string,
  agentVersion: Codec.string,
  engine: Codec.string,
  vramTotalGb: Codec.number,
  vramThresholdGb: Codec.number,
  autoEnabled: Codec.boolean,
  autoStart: Codec.boolean,
  autoUpdate: optionalBoolean,
  startMinimised: optionalBoolean,
  userPresence: Codec.optional(knownPresence),
  onlyWhenIdle: optionalBoolean,
  machineId: Codec.optional(knownMachineId),
  supportedModels: Codec.array(Codec.string),
  taskKinds: Codec.optional(knownTaskKinds),
  modelEngines: Codec.optional(Codec.array(Codec.string)),
  taskInputs: Codec.optional(
    Codec.parsed((value) => TaskInputs.parse(value) ?? null, 'a list of input names per task kind'),
  ),
}

/** A worker's capabilities, as it reports them. */
export const decodeWorkerCapabilities: Decoder<WorkerCapabilities> = Codec.object(capabilityFields)

/** A registered worker, as the worker list shows it. */
const decodeWorkerView: Decoder<WorkerView> = Codec.object({
  ...capabilityFields,
  id: Codec.string,
  status: Codec.oneOf(['online', 'idle', 'offline', 'disabled']),
  lastHeartbeatAt: Codec.nullable(Codec.string),
  pauseReason: Codec.optional(Codec.nullable(Codec.string)),
  pausedBy: Codec.optional(Codec.nullable(Codec.string)),
  ownerUid: Codec.optional(Codec.string),
  registeredAt: Codec.string,
  currentJobId: Codec.nullable(Codec.string),
  freshnessSeconds: Codec.nullable(Codec.number),
  paused: optionalBoolean,
  pausedAt: Codec.optional(Codec.nullable(Codec.string)),
})

/** `GET /workers`: every registered worker. */
export const decodeWorkerList = Codec.object({ workers: Codec.array(decodeWorkerView) })

const decodePendingWorkerView: Decoder<PendingWorkerView> = Codec.object({
  id: Codec.string,
  installId: Codec.string,
  machineName: Codec.string,
  username: Codec.string,
  label: Codec.nullable(Codec.string),
  agentVersion: Codec.string,
  engine: Codec.string,
  vramTotalGb: Codec.number,
  vramThresholdGb: Codec.number,
  supportedModels: Codec.array(Codec.string),
  sourceIp: Codec.string,
  userAgent: Codec.string,
  status: Codec.oneOf(PENDING_WORKER_STATUSES),
  requestedAt: Codec.string,
  decidedAt: Codec.nullable(Codec.string),
  decidedBy: Codec.nullable(Codec.string),
  rejectionReason: Codec.nullable(Codec.string),
  machineId: Codec.nullable(Codec.string),
  sameMachineAs: Codec.array(Codec.object({ id: Codec.string, machineName: Codec.string })),
})

/** `GET /workers/pending`: the registration requests, waiting ones first. */
export const decodePendingWorkers = Codec.object({
  pending: Codec.array(decodePendingWorkerView),
})

/** A worker asking to be registered. */
export const decodeAutoRegisterRequest: Decoder<AutoRegisterRequest> = Codec.object({
  installId: Codec.string,
  registrationSecretHash: Codec.string,
  label: optionalString,
  capabilities: decodeWorkerCapabilities,
  userAgent: Codec.string,
})

/** A queued task, by its kind. */
export const decodeWorkerTaskPayload: Decoder<WorkerTaskPayload> = Codec.union(
  Codec.object({
    kind: Codec.literal('image'),
    prompt: Codec.string,
    negativePrompt: optionalString,
    initImageUrl: optionalString,
    maskUrl: optionalString,
    refImageUrl: optionalString,
    denoise: optionalNumber,
    cfgScale: optionalNumber,
    samplingMethod: optionalString,
    seed: optionalNumber,
    width: optionalNumber,
    height: optionalNumber,
    steps: optionalNumber,
    ext: optionalString,
    options: Codec.optional(Codec.record(Codec.unknown)),
  }),
  Codec.object({
    kind: Codec.literal('llm'),
    messages: Codec.array(Codec.object({ role: Codec.string, content: Codec.string })),
    system: optionalString,
    temperature: optionalNumber,
    topP: optionalNumber,
    maxTokens: optionalNumber,
    stop: Codec.optional(Codec.array(Codec.string)),
    jsonSchema: Codec.optional(Codec.record(Codec.unknown)),
    tools: Codec.optional(Codec.array(Codec.record(Codec.unknown))),
    reasoning: Codec.optional(Codec.oneOf(['low', 'medium', 'high'] as const)),
    images: Codec.optional(Codec.array(Codec.string)),
  }),
  Codec.object({
    kind: Codec.literal('audio_stt'),
    inputUrl: Codec.string,
    language: optionalString,
    translate: optionalBoolean,
    prompt: optionalString,
    vad: optionalBoolean,
    timestamps: Codec.optional(Codec.oneOf(['segment', 'word'] as const)),
  }),
  Codec.object({
    kind: Codec.literal('audio_tts'),
    text: Codec.string,
    voice: optionalString,
    speed: optionalNumber,
    language: optionalString,
    ext: optionalString,
  }),
  Codec.object({
    kind: Codec.literal('video'),
    prompt: Codec.string,
    negativePrompt: optionalString,
    initImageUrl: optionalString,
    seconds: optionalNumber,
    fps: optionalNumber,
    width: optionalNumber,
    height: optionalNumber,
    ext: optionalString,
  }),
  Codec.object({
    kind: Codec.literal('mesh'),
    imageUrl: Codec.string,
    seed: optionalNumber,
    ext: Codec.optional(Codec.literal('glb')),
  }),
  Codec.object({
    kind: Codec.literal('svg'),
    imageUrl: Codec.string,
    temperature: optionalSvgTemperature,
    ext: Codec.optional(Codec.literal('svg')),
  }),
  decodeModelConvertTask,
  decodeSoundTask,
  decodeMusicTask,
)
