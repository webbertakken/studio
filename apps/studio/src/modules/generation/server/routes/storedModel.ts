import type { studioModels } from '../../../../server/db/graphicsSchema'
/**
 * A registry model as the models routes take it in and read it back (docs/specs/015-studio/
 * models-and-profiles.md): the body a save carries, and a `studioModels` row with its JSON columns
 * read through decoders, so neither is ever a shape its types do not hold.
 */
import { Codec, type Decoder } from '../../../../shared/kernel'
import type { ModelEngine } from '../../../../shared/registry/views'
import {
  decodeModelView,
  MODEL_ENGINES,
  type ModelStaticCheck,
  type ModelView,
} from '../../../../shared/registry/views'
import { parseStored } from '../../../../shared/storedJson'
import { telemetry } from '../../../../shared/telemetry'
import {
  decodeParameterSchema,
  type ParameterSchema,
} from '../../../../shared/types/modelParameters'
import {
  WORKER_TASK_KINDS,
  type WorkerModelFile,
  type WorkerTaskKind,
} from '../../../../shared/types/worker'
import { decodeWorkerModelFile } from '../../../../shared/workerModelFile'

/** A model as a save carries it (camelCase, mirrors `studioModels` columns). */
export type ModelInput = {
  readonly id: string
  readonly displayName: string
  readonly kind: WorkerTaskKind
  readonly engine: ModelEngine
  readonly vramGbEstimate?: number | undefined
  readonly description?: string | null | undefined
  readonly files?: readonly WorkerModelFile[] | undefined
  /** cfg, steps, dimensions, sampler and each engine's own flags, checked by the static check. */
  readonly cliDefaults?: Readonly<Record<string, unknown>> | undefined
  readonly supportedFields?: readonly string[] | undefined
  readonly exposedFields?: readonly string[] | undefined
  readonly defaultSettings?: Readonly<Record<string, unknown>> | undefined
  /** The model's parameters with their original defaults; an owner's overrides are never part of a save. */
  readonly parameterSchema?: ParameterSchema | undefined
  readonly enabled?: boolean | undefined
}

const strings = Codec.array(Codec.string)
const settingsRecord = Codec.record(Codec.unknown)

/** A save's body, once its fields are known to be well formed. */
export const decodeModelInput: Decoder<ModelInput> = Codec.object({
  id: Codec.string,
  displayName: Codec.string,
  kind: Codec.oneOf(WORKER_TASK_KINDS),
  engine: Codec.oneOf(MODEL_ENGINES),
  vramGbEstimate: Codec.optional(Codec.number),
  description: Codec.optional(Codec.nullable(Codec.string)),
  files: Codec.optional(Codec.array(decodeWorkerModelFile)),
  cliDefaults: Codec.optional(settingsRecord),
  supportedFields: Codec.optional(strings),
  exposedFields: Codec.optional(strings),
  defaultSettings: Codec.optional(settingsRecord),
  parameterSchema: Codec.optional(decodeParameterSchema),
  enabled: Codec.optional(Codec.boolean),
})

type ModelRow = typeof studioModels.$inferSelect

/** The columns a save writes: every field the input carries, and the static check it ran. */
export type StoredModelColumns = Omit<
  ModelRow,
  'id' | 'liveCheckJson' | 'addedBy' | 'createdAt' | 'updatedAt' | 'parameterOverridesJson'
>

/** A save's input as the `studioModels` columns hold it; `storedModelInput` reads it back. */
export const storedModelColumns = (
  input: ModelInput,
  staticCheck: ModelStaticCheck,
): StoredModelColumns => ({
  displayName: input.displayName,
  kind: input.kind,
  engine: input.engine,
  vramGbEstimate: input.vramGbEstimate ?? 0,
  description: input.description ?? null,
  filesJson: JSON.stringify(input.files ?? []),
  cliDefaultsJson: JSON.stringify(input.cliDefaults ?? {}),
  supportedFieldsJson: JSON.stringify(input.supportedFields ?? []),
  exposedFieldsJson: JSON.stringify(input.exposedFields ?? []),
  defaultSettingsJson: JSON.stringify(input.defaultSettings ?? {}),
  parameterSchemaJson: JSON.stringify(input.parameterSchema ?? []),
  staticCheckJson: JSON.stringify(staticCheck),
  enabled: input.enabled === false ? 0 : 1,
})

/** The row with its JSON columns parsed, as the view decoder reads it. */
const parsedRow = (row: ModelRow) => ({
  ...row,
  files: parseStored(row.filesJson),
  cliDefaults: parseStored(row.cliDefaultsJson),
  supportedFields: parseStored(row.supportedFieldsJson),
  exposedFields: parseStored(row.exposedFieldsJson),
  defaultSettings: parseStored(row.defaultSettingsJson),
  parameterSchema: parseStored(row.parameterSchemaJson),
  staticCheck: parseStored(row.staticCheckJson),
  liveCheck: parseStored(row.liveCheckJson),
  enabled: row.enabled === 1,
})

/** A stored model as the registry shows it, or null (logged) when its row no longer reads. */
export function storedModelView(row: ModelRow): ModelView | null {
  const decoded = decodeModelView(parsedRow(row))
  if (decoded.ok) return decoded.value
  telemetry.degraded('models', 'A stored model no longer reads; left out', {
    modelId: row.id,
    path: decoded.violation.path,
    reason: decoded.violation.message,
  })
  return null
}

/** A stored model as the input a save or a check takes, or null when its row no longer reads. */
export function storedModelInput(row: ModelRow): ModelInput | null {
  const view = storedModelView(row)
  if (view === null) return null
  return {
    id: view.id,
    displayName: view.displayName,
    kind: view.kind,
    engine: view.engine,
    vramGbEstimate: view.vramGbEstimate,
    description: view.description ?? undefined,
    files: view.files,
    cliDefaults: view.cliDefaults,
    supportedFields: view.supportedFields,
    exposedFields: view.exposedFields,
    defaultSettings: view.defaultSettings,
    parameterSchema: view.parameterSchema,
    enabled: view.enabled,
  }
}
