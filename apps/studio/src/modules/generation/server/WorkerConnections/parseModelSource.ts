/**
 * Parse the JSON-encoded `modelSource` column off a `graphicsJobs`
 * row into a typed `WorkerModelSource` before shipping it on an
 * `offer` frame.  Anything malformed falls back to `undefined` so the
 * DO never crashes mid-offer over a stray legacy row.
 */

import { isUnknownArray, isPlainObject } from '../../../../shared/kernel'
import type {
  WorkerModelCliDefaults,
  WorkerModelFile,
  WorkerModelSource,
} from '../../../../shared'
import { isModelEngine } from '../../../../shared/registry/views'
import { isWorkerModelFileRole } from '../../../../shared/workerModelFile'

function isFile(value: unknown): value is WorkerModelFile {
  if (!isPlainObject(value)) return false
  return (
    isWorkerModelFileRole(value.role) &&
    typeof value.url === 'string' &&
    typeof value.filename === 'string'
  )
}

function isCliDefaults(value: unknown): value is WorkerModelCliDefaults {
  if (!isPlainObject(value)) return false
  return (
    typeof value.cfgScale === 'number' &&
    typeof value.steps === 'number' &&
    typeof value.width === 'number' &&
    typeof value.height === 'number'
  )
}

export function parseModelSourceJson(
  raw: string | null | undefined,
): WorkerModelSource | undefined {
  if (raw == null || raw === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isPlainObject(parsed)) return undefined
  const { engine, files, cliDefaults } = parsed
  if (!isModelEngine(engine) || !isUnknownArray(files) || !isCliDefaults(cliDefaults)) {
    return undefined
  }
  const checked = files.filter(isFile)
  if (checked.length !== files.length) return undefined
  return { ...parsed, engine, files: checked, cliDefaults }
}
