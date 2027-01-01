import type { WorkerCapabilities, WorkerInbound, WorkerLogEntry } from '../../../../shared'
import { WORKER_REJECT_CODES } from '../../../../shared'
/**
 * Strict parser for the inbound (worker → server) WebSocket frames.
 *
 * The Cloudflare runtime hands us either a `string` or `ArrayBuffer`.
 * We require text frames (everything in the protocol is JSON), parse
 * the body, then validate the shape against the discriminated union.
 *
 * Returns a tagged result so the orchestrator can respond with a
 * `protocol_violation` error without inspecting exception types.
 */
import { isPlainObject, memberOf } from '../../../../shared/kernel'
import { JobProgress } from '../../../../shared/types/jobProgress'
import { LentRun } from '../../../../shared/types/lentRun'
import { TaskInputs } from '../../../../shared/types/taskInputs'
import { MachineId } from '../../../../shared/workers/machineId'

export type ParseFailure = {
  ok: false
  reason: 'non_text_frame' | 'not_json' | 'missing_type' | 'unknown_type' | 'invalid_payload'
  detail?: string | undefined
}

type ParseSuccess = { ok: true; frame: WorkerInbound }
type ParseResult = ParseSuccess | ParseFailure

type InboundType = WorkerInbound['type']

const LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error'])

function isCapabilities(value: unknown): value is WorkerCapabilities {
  if (!isPlainObject(value)) return false
  return (
    typeof value.machineName === 'string' &&
    typeof value.username === 'string' &&
    typeof value.agentVersion === 'string' &&
    typeof value.engine === 'string' &&
    typeof value.vramTotalGb === 'number' &&
    typeof value.vramThresholdGb === 'number' &&
    typeof value.autoEnabled === 'boolean' &&
    typeof value.autoStart === 'boolean' &&
    Array.isArray(value.supportedModels) &&
    value.supportedModels.every((s) => typeof s === 'string')
  )
}

/** The job a worker reports it holds: an id, `null` for none, or not said (an older worker). */
const isReportedJobId = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || typeof value === 'string'

/**
 * The capabilities as the studio keeps them: the optional worker settings (`autoUpdate`,
 * `startMinimised`, `onlyWhenIdle`, `gpuHeldByOthers`, `userPresence`, `machineId`) only when they are well
 * formed, so an older or odd worker reads as unknown and never fails its frame (docs/specs/015-studio/worker-pool.md, "Worker settings").
 */
function normaliseCapabilities(value: WorkerCapabilities): WorkerCapabilities {
  const {
    autoUpdate,
    startMinimised,
    userPresence,
    onlyWhenIdle,
    gpuHeldByOthers,
    machineId,
    taskInputs,
    ...required
  } = value
  const knownInputs = TaskInputs.parse(taskInputs)
  const knownMachineId = MachineId.parse(machineId)
  return {
    ...required,
    ...(typeof autoUpdate === 'boolean' ? { autoUpdate } : {}),
    ...(typeof startMinimised === 'boolean' ? { startMinimised } : {}),
    ...(userPresence === 'idle' || userPresence === 'active' ? { userPresence } : {}),
    ...(typeof onlyWhenIdle === 'boolean' ? { onlyWhenIdle } : {}),
    ...(typeof gpuHeldByOthers === 'boolean' ? { gpuHeldByOthers } : {}),
    ...(knownMachineId === undefined ? {} : { machineId: knownMachineId }),
    ...(knownInputs === undefined ? {} : { taskInputs: knownInputs }),
  }
}

function isLogEntry(value: unknown): value is WorkerLogEntry {
  if (!isPlainObject(value)) return false
  if (typeof value.ts !== 'string') return false
  if (typeof value.level !== 'string' || !LOG_LEVELS.has(value.level)) return false
  if (typeof value.category !== 'string') return false
  if (typeof value.message !== 'string') return false
  if (value.jobId !== undefined && typeof value.jobId !== 'string') return false
  return true
}

function fail(reason: ParseFailure['reason'], detail?: string): ParseFailure {
  return { ok: false, reason, detail }
}

/** One parser per inbound frame type: it checks the frame's fields and builds the typed frame. */
const FRAME_PARSERS: Readonly<
  Record<InboundType, (body: Readonly<Record<string, unknown>>) => ParseResult>
> = {
  hello: (body) => {
    if (typeof body.authToken !== 'string') return fail('invalid_payload', 'hello.authToken')
    if (!isCapabilities(body.capabilities)) return fail('invalid_payload', 'hello.capabilities')
    if (!isReportedJobId(body.currentJobId)) return fail('invalid_payload', 'hello.currentJobId')
    return {
      ok: true,
      frame: {
        type: 'hello',
        authToken: body.authToken,
        capabilities: normaliseCapabilities(body.capabilities),
        ...(body.currentJobId === undefined ? {} : { currentJobId: body.currentJobId }),
      },
    }
  },
  heartbeat: (body) => {
    if (!isCapabilities(body.capabilities)) return fail('invalid_payload', 'heartbeat.capabilities')
    if (!isReportedJobId(body.currentJobId)) {
      return fail('invalid_payload', 'heartbeat.currentJobId')
    }
    return {
      ok: true,
      frame: {
        type: 'heartbeat',
        capabilities: normaliseCapabilities(body.capabilities),
        ...(body.currentJobId === undefined ? {} : { currentJobId: body.currentJobId }),
      },
    }
  },
  accept: (body) => {
    if (typeof body.jobId !== 'string') return fail('invalid_payload', 'accept.jobId')
    return { ok: true, frame: { type: 'accept', jobId: body.jobId } }
  },
  reject: (body) => {
    if (typeof body.jobId !== 'string') return fail('invalid_payload', 'reject.jobId')
    if (typeof body.reason !== 'string') return fail('invalid_payload', 'reject.reason')
    // Forward-compat: only the codes this studio knows are surfaced;
    // anything else degrades to the free-text reason path.
    const code = memberOf(WORKER_REJECT_CODES, body.code)
    return {
      ok: true,
      frame:
        code === null
          ? { type: 'reject', jobId: body.jobId, reason: body.reason }
          : { type: 'reject', jobId: body.jobId, reason: body.reason, code },
    }
  },
  completeJson: (body) => {
    if (typeof body.jobId !== 'string') return fail('invalid_payload', 'completeJson.jobId')
    if (!('result' in body)) return fail('invalid_payload', 'completeJson.result')
    const prompt = typeof body.prompt === 'string' ? body.prompt : undefined
    const frame: WorkerInbound =
      prompt === undefined
        ? { type: 'completeJson', jobId: body.jobId, result: body.result }
        : { type: 'completeJson', jobId: body.jobId, result: body.result, prompt }
    return { ok: true, frame }
  },
  fail: (body) => {
    if (typeof body.jobId !== 'string') return fail('invalid_payload', 'fail.jobId')
    if (typeof body.error !== 'string') return fail('invalid_payload', 'fail.error')
    if (typeof body.retryable !== 'boolean') return fail('invalid_payload', 'fail.retryable')
    return {
      ok: true,
      frame: {
        type: 'fail',
        jobId: body.jobId,
        error: body.error,
        retryable: body.retryable,
      },
    }
  },
  logBatch: (body) => {
    if (!Array.isArray(body.entries)) return fail('invalid_payload', 'logBatch.entries not array')
    for (const entry of body.entries) {
      if (!isLogEntry(entry)) return fail('invalid_payload', 'logBatch.entry')
    }
    return { ok: true, frame: { type: 'logBatch', entries: body.entries } }
  },
  readyForMore: (_body) => {
    return { ok: true, frame: { type: 'readyForMore' } }
  },
  progress: (body) => {
    if (typeof body.jobId !== 'string') return fail('invalid_payload', 'progress.jobId')
    const stage = JobProgress.stageOf(body)
    if (stage === null) return fail('invalid_payload', 'progress.stage, step or steps')
    return { ok: true, frame: { type: 'progress', jobId: body.jobId, ...stage } }
  },
  lentRuns: (body) => {
    const runs = LentRun.parseAll(body.runs)
    if (runs === null) return fail('invalid_payload', 'lentRuns.runs')
    return { ok: true, frame: { type: 'lentRuns', runs } }
  },
}

const isInboundType = (type: string): type is InboundType => Object.hasOwn(FRAME_PARSERS, type)

export function parseInbound(raw: string | ArrayBuffer): ParseResult {
  if (typeof raw !== 'string') return fail('non_text_frame')

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return fail('not_json')
  }
  if (!isPlainObject(body)) return fail('not_json', 'top-level value is not an object')

  const type = body.type
  if (typeof type !== 'string' || type.length === 0) return fail('missing_type')
  if (!isInboundType(type)) return fail('unknown_type', type)

  return FRAME_PARSERS[type](body)
}
