import { isPlainObject, isOneOf } from '../kernel'
import {
  BENCH_MODES,
  type BenchMode,
  BENCH_TIERS,
  BENCH_BASE_KINDS,
  BENCH_ROUTES,
  BENCH_USAGES,
  BENCH_AVAILABILITIES,
  BENCH_VERDICTS,
  type BenchVerdict,
  BENCH_MAX_TEXT,
  BENCH_MAX_PROMPT,
  BENCH_MAX_REASONING,
  BENCH_ID_PATTERN,
  type BenchRect,
  type BenchBox,
  type BenchPromptSource,
  type BenchCase,
  type BenchModel,
  type BenchNoiseFloor,
  type BenchBoxMetrics,
  type BenchGenerateMetrics,
  type BenchMetrics,
  type BenchResultInput,
} from './bench'

export type BenchParse<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string }

type Json = Record<string, unknown>

const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max

const share = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const nonNegativeOrNull = (value: unknown): value is number | null =>
  value === null || (finite(value) && value >= 0)

class Rejection extends Error {}

const fail = (message: string): never => {
  throw new Rejection(message)
}

const guard = <T>(build: () => T): BenchParse<T> => {
  try {
    return { ok: true, value: build() }
  } catch (error) {
    if (error instanceof Rejection) return { ok: false, error: error.message }
    throw error
  }
}

export const isBenchId = (value: unknown): value is string =>
  typeof value === 'string' && BENCH_ID_PATTERN.test(value)

const readRect = (value: unknown, where: string): BenchRect => {
  if (!isPlainObject(value)) return fail(`${where}: box must be an object`)
  const { left, top, right, bottom } = value
  if (!share(left) || !share(top) || !share(right) || !share(bottom)) {
    return fail(`${where}: box edges must be shares from 0 to 1`)
  }
  if (left >= right || top >= bottom) return fail(`${where}: box is empty`)
  return { left, top, right, bottom }
}

/**
 * A case's prompt as its mode has it: a generate case holds no boxes and needs its prompt; a
 * removal or edit case holds one to three boxes and no prompt.
 */
const promptForMode = (mode: BenchMode, boxCount: number, prompt: unknown): string | null => {
  if (mode === 'generate') {
    if (boxCount > 0) return fail('a generate case holds no boxes')
    if (!text(prompt, BENCH_MAX_PROMPT)) return fail('a generate case needs its prompt')
    return prompt
  }
  if (boxCount < 1 || boxCount > 3) return fail('a case holds one to three boxes')
  if (prompt !== null) return fail('only a generate case has a prompt')
  return null
}

export const parseBenchCase = (value: unknown): BenchParse<BenchCase> =>
  guard(() => {
    if (!isPlainObject(value)) return fail('case must be an object')
    const { id, version, mode, tier, baseKind, title, source, width, height, boxes, sortOrder } =
      value
    const prompt = value.prompt ?? null
    const promptSource = value.promptSource ?? null
    if (!isBenchId(id)) return fail('case id must be a lowercase slug')
    if (!isBenchId(version)) return fail('version must be a slug')
    if (!isOneOf(BENCH_MODES, mode)) return fail('mode must be removal or edit')
    if (!isOneOf(BENCH_TIERS, tier)) return fail('tier must be easy, medium or hard')
    if (!isOneOf(BENCH_BASE_KINDS, baseKind)) return fail('baseKind must be photo or generated')
    if (!text(title, 120)) return fail('title is required')
    if (!text(source, 200)) return fail('source is required')
    if (!finite(width) || !finite(height) || width < 64 || height < 64) {
      return fail('width and height must be at least 64')
    }
    if (!Array.isArray(boxes)) return fail('boxes must be a list')
    const checkedPrompt = promptForMode(mode, boxes.length, prompt)
    const parsedSource = readPromptSource(promptSource, mode)
    const parsedBoxes = boxes.map((box: unknown, index): BenchBox => {
      const where = `boxes[${index}]`
      if (!isPlainObject(box)) return fail(`${where} must be an object`)
      if (!isBenchId(box.id)) return fail(`${where}: id must be a slug`)
      if (!text(box.instruction, BENCH_MAX_TEXT)) return fail(`${where}: instruction required`)
      if (!text(box.expect, BENCH_MAX_TEXT)) return fail(`${where}: expect required`)
      return {
        id: box.id,
        box: readRect(box.box, where),
        instruction: box.instruction,
        expect: box.expect,
      }
    })
    if (!finite(sortOrder)) return fail('sortOrder must be a number')
    return {
      id,
      version,
      mode,
      tier,
      baseKind,
      title,
      source,
      width,
      height,
      boxes: parsedBoxes,
      prompt: checkedPrompt,
      promptSource: parsedSource,
      sortOrder,
    }
  })

const readPromptSource = (value: unknown, mode: BenchMode): BenchPromptSource | null => {
  if (value === null) return null
  if (mode !== 'generate') return fail('only a generate case has a prompt source')
  if (!isPlainObject(value)) return fail('promptSource must be an object or null')
  const { url, author } = value
  if (typeof url !== 'string' || !/^https:\/\/[^\s]{4,500}$/.test(url)) {
    return fail('promptSource.url must be an https link')
  }
  if (author !== undefined && author !== null && !text(author, 120)) {
    return fail('promptSource.author must be text or null')
  }
  return { url, author: typeof author === 'string' ? author : null }
}

export const parseBenchModel = (value: unknown): BenchParse<BenchModel> =>
  guard(() => {
    if (!isPlainObject(value)) return fail('model must be an object')
    const { id, label, provider, route, modes, licence, usage, availability, priceUsd, note } =
      value
    if (!isBenchId(id)) return fail('model id must be a lowercase slug')
    if (!text(label, 80)) return fail('label is required')
    if (!text(provider, 80)) return fail('provider is required')
    if (!isOneOf(BENCH_ROUTES, route)) return fail('route must be local, hosted or aggregator')
    if (
      !Array.isArray(modes) ||
      modes.length === 0 ||
      !modes.every((mode) => isOneOf(BENCH_MODES, mode))
    ) {
      return fail('modes must list removal and/or edit')
    }
    if (!text(licence, 120)) return fail('licence is required')
    if (!isOneOf(BENCH_USAGES, usage)) return fail('usage must be production or research-only')
    if (!isOneOf(BENCH_AVAILABILITIES, availability)) return fail('availability is unknown')
    if (!nonNegativeOrNull(priceUsd)) return fail('priceUsd must be a non-negative number or null')
    if (typeof note !== 'string' || note.length > BENCH_MAX_TEXT) return fail('note too long')
    const sortOrder = value.sortOrder
    if (!finite(sortOrder)) return fail('sortOrder must be a number')
    const noiseFloor = readNoiseFloor(value.noiseFloor ?? null)
    return {
      id,
      label,
      provider,
      route,
      modes: [...new Set(modes)],
      licence,
      usage,
      availability,
      priceUsd,
      note,
      noiseFloor,
      sortOrder,
    }
  })

const readNoiseFloor = (value: unknown): BenchNoiseFloor | null => {
  if (value === null) return null
  if (!isPlainObject(value)) return fail('noiseFloor must be an object or null')
  const { p50, p99, threshold, controls } = value
  const level = (entry: unknown): entry is number => finite(entry) && entry >= 0 && entry <= 255
  if (!level(p50) || !level(p99) || !level(threshold)) {
    return fail('noiseFloor levels must be 0 to 255')
  }
  if (!finite(controls) || controls < 1) return fail('noiseFloor needs at least one control')
  return { p50, p99, threshold, controls }
}

const readGenerateMetrics = (value: Json): BenchGenerateMetrics => {
  const { width, height, clutter, elementCount, artefacts } = value
  if (!finite(width) || !finite(height) || width < 1 || height < 1) {
    return fail('metrics.width and height must be positive')
  }
  if (!share(clutter)) return fail('metrics.clutter must be a share')
  const count = elementCount ?? null
  if (count !== null && (!finite(count) || count < 0)) return fail('metrics.elementCount invalid')
  if (!Array.isArray(artefacts) || !artefacts.every((item) => text(item, 80))) {
    return fail('metrics.artefacts must list short names')
  }
  return {
    kind: 'generate',
    width,
    height,
    clutter,
    elementCount: count,
    artefacts: artefacts,
  }
}

const readMetrics = (value: unknown): BenchMetrics | null => {
  if (value === null) return null
  if (!isPlainObject(value)) return fail('metrics must be an object or null')
  if (value.kind === 'generate') return readGenerateMetrics(value)
  if (value.kind !== 'edit') return fail('metrics.kind must be edit or generate')
  if (!Array.isArray(value.boxes)) return fail('metrics.boxes must be a list')
  const boxes = value.boxes.map((box: unknown, index): BenchBoxMetrics => {
    const where = `metrics.boxes[${index}]`
    if (!isPlainObject(box)) return fail(`${where} must be an object`)
    if (!isBenchId(box.boxId)) return fail(`${where}: boxId must be a slug`)
    if (!text(box.verdict, 40)) return fail(`${where}: verdict required`)
    if (typeof box.placed !== 'boolean') return fail(`${where}: placed must be a boolean`)
    if (!finite(box.changeStrength)) return fail(`${where}: changeStrength must be a number`)
    if (!share(box.coverage) || !share(box.iou))
      return fail(`${where}: coverage and iou are shares`)
    return {
      boxId: box.boxId,
      verdict: box.verdict,
      placed: box.placed,
      changeStrength: box.changeStrength,
      coverage: box.coverage,
      iou: box.iou,
    }
  })
  if (!share(value.leakage)) return fail('metrics.leakage must be a share')
  if (!share(value.drift)) return fail('metrics.drift must be a share')
  const textureTell = value.textureTell ?? null
  if (textureTell !== null && !finite(textureTell))
    return fail('metrics.textureTell must be a number')
  return { kind: 'edit', boxes, leakage: value.leakage, drift: value.drift, textureTell }
}

/** A result's error, cut to length: a failed result needs one, any result may carry text or none. */
const readResultError = (status: 'ok' | 'failed', error: unknown): string | null => {
  if (status === 'failed' && !text(error, BENCH_MAX_TEXT)) {
    return fail('a failed result needs its error')
  }
  if (error !== null && error !== undefined && typeof error !== 'string') {
    return fail('error must be text or null')
  }
  return typeof error === 'string' ? error.slice(0, BENCH_MAX_TEXT) : null
}

/** The run's scalar details, texts cut to length; anything else it holds is left out. */
const readRunInfo = (runInfo: unknown): Record<string, string | number | boolean> => {
  if (runInfo !== undefined && !isPlainObject(runInfo)) return fail('runInfo must be an object')
  const info: Record<string, string | number | boolean> = {}
  for (const [key, entry] of Object.entries(runInfo ?? {})) {
    if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') {
      info[key] = typeof entry === 'string' ? entry.slice(0, BENCH_MAX_TEXT) : entry
    }
  }
  return info
}

export const parseBenchResultInput = (value: unknown): BenchParse<BenchResultInput> =>
  guard(() => {
    if (!isPlainObject(value)) return fail('result must be an object')
    const { status, error, costUsd, seconds, runInfo } = value
    if (status !== 'ok' && status !== 'failed') return fail('status must be ok or failed')
    const checkedError = readResultError(status, error)
    const cost = costUsd ?? null
    const took = seconds ?? null
    if (!nonNegativeOrNull(cost)) return fail('costUsd must be non-negative or null')
    if (!nonNegativeOrNull(took)) return fail('seconds must be non-negative or null')
    const info = readRunInfo(runInfo)
    const metrics = readMetrics(value.metrics ?? null)
    if (status === 'ok' && metrics === null) return fail('an ok result needs its metrics')
    const matchedMetrics = readMetrics(value.matchedMetrics ?? null)
    if (matchedMetrics !== null && matchedMetrics.kind !== 'edit') {
      return fail('matchedMetrics must be edit metrics')
    }
    return {
      status,
      error: checkedError,
      metrics,
      costUsd: cost,
      seconds: took,
      runInfo: info,
      matchedMetrics,
    }
  })

export const parseBenchVerdict = (
  value: unknown,
): BenchParse<{ readonly verdict: BenchVerdict | null; readonly note: string | null }> =>
  guard(() => {
    if (!isPlainObject(value)) return fail('verdict must be an object')
    const { verdict, note } = value
    if (verdict !== null && !isOneOf(BENCH_VERDICTS, verdict)) {
      return fail('verdict must be pass, fail or null')
    }
    if (note !== undefined && note !== null && typeof note !== 'string') {
      return fail('note must be text')
    }
    if (typeof note === 'string' && note.length > BENCH_MAX_TEXT) return fail('note too long')
    const trimmed = typeof note === 'string' ? note.trim() : ''
    return { verdict, note: trimmed === '' ? null : trimmed }
  })

export const parseBenchDecision = (
  value: unknown,
): BenchParse<{ readonly modelId: string; readonly reasoning: string }> =>
  guard(() => {
    if (!isPlainObject(value)) return fail('decision must be an object')
    if (!isBenchId(value.modelId)) return fail('modelId must be a slug')
    if (!text(value.reasoning, BENCH_MAX_REASONING)) return fail('reasoning is required')
    return { modelId: value.modelId, reasoning: value.reasoning }
  })
