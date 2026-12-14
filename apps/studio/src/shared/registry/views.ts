/**
 * What the studio's model registry answers the Settings UI (docs/specs/015-studio/
 * models-and-profiles.md): models, task profiles and per-game bindings. The worker routes build
 * these views and the client reads every answer through these decoders, so the two never drift.
 *
 * A model's or a profile's kind and a model's engine and file roles are lists a newer server can
 * grow: a list answer drops the entry that holds a newer one (logged once), where a fallback could
 * be saved back as a different model; everything else is strict.
 */

import { Codec, Tolerant, type Decoder, isOneOf } from '../kernel'
import { decodeParameterSchema, type ParameterSchema } from '../types/modelParameters'
import { WORKER_TASK_KINDS, type WorkerModelFile, type WorkerTaskKind } from '../types/worker'
import { decodeWorkerModelFile } from '../workerModelFile'

/** The inference engines a model runs on. */
export const MODEL_ENGINES = [
  'sd-cpp',
  'llama-cpp',
  'onnx',
  'torch',
  'convert',
  'sa3-cpp',
  'ace-music',
  'synthetic',
] as const
export type ModelEngine = (typeof MODEL_ENGINES)[number]

export const isModelEngine = (value: unknown): value is ModelEngine => isOneOf(MODEL_ENGINES, value)

/** The checks a save runs (capabilities, CLI defaults, a HEAD per file), as stored on the model. */
export type ModelStaticCheck = {
  readonly ok: boolean
  readonly checkedAt: string
  /** Each file's size by its file name, null when its HEAD gave none. */
  readonly fileSizes?: Readonly<Record<string, number | null>>
  /** Every failed check, joined with `; `. */
  readonly error?: string
}

/** The last verification job run against the model, as stored on the model. */
export type ModelLiveCheck = {
  readonly ok: boolean
  readonly ranAt: string
  readonly sampleAssetKey?: string
  readonly error?: string
}

export type ModelView = {
  readonly id: string
  readonly displayName: string
  readonly kind: WorkerTaskKind
  readonly engine: ModelEngine
  readonly vramGbEstimate: number
  readonly description: string | null
  readonly files: readonly WorkerModelFile[]
  readonly cliDefaults: Readonly<Record<string, unknown>>
  readonly supportedFields: readonly string[]
  readonly exposedFields: readonly string[]
  readonly defaultSettings: Readonly<Record<string, unknown>>
  /** The model's parameters with their original defaults (`modelParameters.ts`). */
  readonly parameterSchema: ParameterSchema
  readonly staticCheck: ModelStaticCheck | null
  readonly liveCheck: ModelLiveCheck | null
  readonly enabled: boolean
  /** Who added it (the actor label), or null when it was not recorded. */
  readonly addedBy: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type ProfileView = {
  readonly id: string
  readonly displayName: string
  readonly kind: WorkerTaskKind
  readonly requiredFields: readonly string[]
  readonly inputs: Readonly<Record<string, unknown>>
  readonly outputs: Readonly<Record<string, unknown>>
  readonly settings: Readonly<Record<string, unknown>>
  readonly defaultModelId: string | null
  readonly enabled: boolean
  /** Models whose `exposedFields ⊇ requiredFields`. */
  readonly compatibleModelIds: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

/** One game's binding of a profile key to a profile, a model and overrides. */
export type GameSettingView = {
  readonly gameId: string
  readonly profileKey: string
  readonly profileId: string
  /** The model it pins (its profile's default when the save named none); null when neither did. */
  readonly modelId: string | null
  readonly overrides: Readonly<Record<string, unknown>>
  readonly updatedAt: string
}

const strings = Codec.array(Codec.string)
const settingsRecord = Codec.record(Codec.unknown)

const decodeStaticCheck: Decoder<ModelStaticCheck> = Codec.object({
  ok: Codec.boolean,
  checkedAt: Codec.string,
  fileSizes: Codec.optional(Codec.record(Codec.nullable(Codec.number))),
  error: Codec.optional(Codec.string),
})

const decodeLiveCheck: Decoder<ModelLiveCheck> = Codec.object({
  ok: Codec.boolean,
  ranAt: Codec.string,
  sampleAssetKey: Codec.optional(Codec.string),
  error: Codec.optional(Codec.string),
})

export const decodeModelView: Decoder<ModelView> = Codec.object({
  id: Codec.string,
  displayName: Codec.string,
  kind: Codec.growable(WORKER_TASK_KINDS),
  engine: Codec.growable(MODEL_ENGINES),
  vramGbEstimate: Codec.number,
  description: Codec.nullable(Codec.string),
  files: Codec.array(decodeWorkerModelFile),
  cliDefaults: settingsRecord,
  supportedFields: strings,
  exposedFields: strings,
  defaultSettings: settingsRecord,
  parameterSchema: decodeParameterSchema,
  staticCheck: Codec.nullable(decodeStaticCheck),
  liveCheck: Codec.nullable(decodeLiveCheck),
  enabled: Codec.boolean,
  addedBy: Codec.nullable(Codec.string),
  createdAt: Codec.string,
  updatedAt: Codec.string,
})

/** `GET /models`. */
export type ModelsAnswer = { readonly models: readonly ModelView[] }

export const decodeModelsAnswer: Decoder<ModelsAnswer> = Codec.object({
  models: Tolerant.list(decodeModelView, 'studio model'),
})

/** `POST /models/from-huggingface`: the model it added, and its static check. */
export type HuggingFaceModelAnswer = {
  readonly model: ModelView
  readonly staticCheck: ModelStaticCheck
}

export const decodeHuggingFaceModelAnswer: Decoder<HuggingFaceModelAnswer> = Codec.object({
  model: decodeModelView,
  staticCheck: decodeStaticCheck,
})

/** `POST /models/:id/verify-run`: the verification job it queued. */
export type VerificationAnswer = { readonly verificationJobId: string }

export const decodeVerificationAnswer: Decoder<VerificationAnswer> = Codec.object({
  verificationJobId: Codec.string,
})

/** `DELETE /models/:id` refused with 409: the profiles and game bindings that hold the model. */
export type ModelInUse = { readonly error: string; readonly referencedBy: readonly string[] }

export const decodeModelInUse: Decoder<Pick<ModelInUse, 'referencedBy'>> = Codec.object({
  referencedBy: strings,
})

export const decodeProfileView: Decoder<ProfileView> = Codec.object({
  id: Codec.string,
  displayName: Codec.string,
  kind: Codec.growable(WORKER_TASK_KINDS),
  requiredFields: strings,
  inputs: settingsRecord,
  outputs: settingsRecord,
  settings: settingsRecord,
  defaultModelId: Codec.nullable(Codec.string),
  enabled: Codec.boolean,
  compatibleModelIds: strings,
  createdAt: Codec.string,
  updatedAt: Codec.string,
})

/** `GET /profiles`. */
export type ProfilesAnswer = { readonly profiles: readonly ProfileView[] }

export const decodeProfilesAnswer: Decoder<ProfilesAnswer> = Codec.object({
  profiles: Tolerant.list(decodeProfileView, 'studio profile'),
})

export const decodeGameSettingView: Decoder<GameSettingView> = Codec.object({
  gameId: Codec.string,
  profileKey: Codec.string,
  profileId: Codec.string,
  modelId: Codec.nullable(Codec.string),
  overrides: settingsRecord,
  updatedAt: Codec.string,
})

/** `GET /games/:gameId/settings`. */
export type GameSettingsAnswer = { readonly settings: readonly GameSettingView[] }

export const decodeGameSettingsAnswer: Decoder<GameSettingsAnswer> = Codec.object({
  settings: Codec.array(decodeGameSettingView),
})
