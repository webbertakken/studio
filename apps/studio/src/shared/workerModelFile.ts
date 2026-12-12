import { Codec, type Decoder } from './kernel'
import type { WorkerModelFile } from './types/worker'

/** The file roles this build knows; the worker's engines can grow them. */
const MODEL_FILE_ROLES = [
  'diffusion-model',
  'text-encoder',
  'text-encoder-vision',
  'text-encoder-clip-l',
  'text-encoder-t5xxl',
  'vae',
  'lora',
  'model',
  'tokenizer',
  'conditioner',
] as const satisfies readonly WorkerModelFile['role'][]

/** Whether a value is a file role this build knows. */
export const isWorkerModelFileRole = (value: unknown): value is WorkerModelFile['role'] =>
  MODEL_FILE_ROLES.some((role) => role === value)

/**
 * A model file as the studio stores it and the models editor accepts it. A newer role is refused,
 * flagged as unknown, so a list of models can drop the model that holds it.
 */
export const decodeWorkerModelFile: Decoder<WorkerModelFile> = Codec.object({
  role: Codec.growable(MODEL_FILE_ROLES),
  url: Codec.string,
  filename: Codec.string,
  approxBytes: Codec.optional(Codec.number),
  sha256: Codec.optional(Codec.string),
})
