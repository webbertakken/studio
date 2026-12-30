import { and, eq } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioModels } from '../../../server/db/graphicsSchema'
import {
  isJudgePipeline,
  isTorchPipeline,
  type WorkerModelCliDefaults,
  type WorkerModelFile,
  type WorkerModelSource,
} from '../../../shared'
/**
 * D1-backed lookup that replaces the hardcoded `modelRegistry.ts`.
 *
 * Reads one `studioModels` row by id and turns it into the
 * `WorkerModelSource` shape the orchestrator ships on every offer.
 * Returns `null` when the row is missing or disabled — callers
 * upstream (`queue.ts` promote / create / retry) treat that as a
 * 400 instead of silently shipping a half-built claim.
 *
 * Lives separately from the route + orchestrator code so the seed
 * SQL migration (`0017_seed_registry.sql`) and any future
 * D1-backed UI flows share one well-tested helper.
 */
import { isPlainObject, isWholeNumber } from '../../../shared/kernel'
import { isModelEngine } from '../../../shared/registry/views'
import { storedList, storedRecord } from '../../../shared/storedJson'
import { telemetry } from '../../../shared/telemetry'
import { decodeWorkerModelFile } from '../../../shared/workerModelFile'

/** The model's stored files; one it cannot read is dropped and logged. */
function readModelFiles(modelId: string, raw: string): readonly WorkerModelFile[] {
  const { values, dropped } = storedList(raw, decodeWorkerModelFile)
  if (dropped > 0)
    telemetry.degraded('generation', 'Dropped stored model files it cannot read', {
      modelId,
      dropped,
    })
  return values
}

type StoredCliDefaults = ReturnType<typeof storedRecord>

/**
 * Flow / instruction-edit model flags (Qwen-Image-Edit). Passed through verbatim so the worker can
 * emit `--flow-shift` / the zero-cond-t model arg / `--offload-to-cpu` / `--mmap` / `--max-vram`.
 */
function flowModelFlags(record: StoredCliDefaults): Partial<WorkerModelCliDefaults> {
  return {
    ...(typeof record.flowShift === 'number' ? { flowShift: record.flowShift } : {}),
    ...(typeof record.zeroCondT === 'boolean' ? { zeroCondT: record.zeroCondT } : {}),
    ...(typeof record.offloadToCpu === 'boolean' ? { offloadToCpu: record.offloadToCpu } : {}),
    ...(typeof record.mmap === 'boolean' ? { mmap: record.mmap } : {}),
    ...(typeof record.maxVramGib === 'number' && record.maxVramGib > 0
      ? { maxVramGib: record.maxVramGib }
      : {}),
    ...(isWholeNumber(record.keepWarmSeconds, 1)
      ? { keepWarmSeconds: record.keepWarmSeconds }
      : {}),
    ...(isWholeNumber(record.contextSize, 1) ? { contextSize: record.contextSize } : {}),
    ...(isPlainObject(record.chatTemplateKwargs)
      ? { chatTemplateKwargs: record.chatTemplateKwargs }
      : {}),
  }
}

/** A torch (mesh, svg, image or judge) model: its pipeline and how its GLB is shaped (models-and-profiles.md). */
function torchModelFlags(record: StoredCliDefaults): Partial<WorkerModelCliDefaults> {
  return {
    ...(isTorchPipeline(record.pipeline) || isJudgePipeline(record.pipeline)
      ? { pipeline: record.pipeline }
      : {}),
    ...(isWholeNumber(record.resolution, 1) ? { resolution: record.resolution } : {}),
    ...(typeof record.lowVram === 'boolean' ? { lowVram: record.lowVram } : {}),
    ...(isWholeNumber(record.decimationTarget, 1)
      ? { decimationTarget: record.decimationTarget }
      : {}),
    ...(isWholeNumber(record.textureSize, 1) ? { textureSize: record.textureSize } : {}),
  }
}

/** A sound model's longest sound (models-and-profiles.md, "Sound model"); dropped when malformed. */
function soundModelFlags(record: StoredCliDefaults): Partial<WorkerModelCliDefaults> {
  const maxSeconds = record.maxSeconds
  return typeof maxSeconds === 'number' && Number.isFinite(maxSeconds) && maxSeconds > 0
    ? { maxSeconds }
    : {}
}

function readCliDefaults(raw: string): WorkerModelCliDefaults {
  const record = storedRecord(raw)
  return {
    cfgScale: typeof record.cfgScale === 'number' ? record.cfgScale : 0,
    steps: typeof record.steps === 'number' ? record.steps : 0,
    width: typeof record.width === 'number' ? record.width : 0,
    height: typeof record.height === 'number' ? record.height : 0,
    ...(typeof record.samplingMethod === 'string' ? { samplingMethod: record.samplingMethod } : {}),
    ...flowModelFlags(record),
    ...torchModelFlags(record),
    ...soundModelFlags(record),
  }
}

export async function resolveModelSourceFromDatabase(
  database: GraphicsDatabase,
  modelId: string,
): Promise<WorkerModelSource | null> {
  const row = await database
    .select({
      engine: studioModels.engine,
      filesJson: studioModels.filesJson,
      cliDefaultsJson: studioModels.cliDefaultsJson,
      enabled: studioModels.enabled,
    })
    .from(studioModels)
    .where(and(eq(studioModels.id, modelId), eq(studioModels.enabled, 1)))
    .get()
  if (!row) return null
  const engine = row.engine
  if (!isModelEngine(engine)) return null
  return {
    engine,
    files: readModelFiles(modelId, row.filesJson),
    cliDefaults: readCliDefaults(row.cliDefaultsJson),
  }
}
