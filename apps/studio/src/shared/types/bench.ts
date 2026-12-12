/**
 * The FTD model benchmark's shared language (docs/specs/015-studio/model-benchmark.md): cases,
 * models, results and decisions, their validation, and the pure rules the page and the runner both
 * apply (auto pass, which verdict counts, a model's summary). The worker, the studio page and the
 * `yarn ftd:bench` runner all import this one file, so the wire never drifts.
 */

import { sumBy } from '../kernel'
import { PrivateAssetPolicy } from '../kernel'

export const BENCH_MODES = ['removal', 'edit', 'generate'] as const
export type BenchMode = (typeof BENCH_MODES)[number]

/** Each mode's value, built by `build`. */
export const perBenchMode = <T>(build: (mode: BenchMode) => T): Record<BenchMode, T> => ({
  removal: build('removal'),
  edit: build('edit'),
  generate: build('generate'),
})

export const BENCH_TIERS = ['easy', 'medium', 'hard'] as const
type BenchTier = (typeof BENCH_TIERS)[number]

export const BENCH_BASE_KINDS = ['photo', 'generated'] as const
type BenchBaseKind = (typeof BENCH_BASE_KINDS)[number]

export const BENCH_ROUTES = ['local', 'hosted', 'aggregator'] as const
type BenchRoute = (typeof BENCH_ROUTES)[number]

export const BENCH_USAGES = ['production', 'research-only'] as const
type BenchUsage = (typeof BENCH_USAGES)[number]

export const BENCH_AVAILABILITIES = [
  'ready',
  'needs-key',
  'needs-setup',
  'unavailable',
] as const
export type BenchAvailability = (typeof BENCH_AVAILABILITIES)[number]

export const BENCH_VERDICTS = ['pass', 'fail'] as const
export type BenchVerdict = (typeof BENCH_VERDICTS)[number]

/** The frozen bench version results belong to. */
export const BENCH_VERSION = 'v1'

/**
 * The game id of the benchmark's jobs on the shared studio worker queue (like `_verification`):
 * out of every FTD photo set, and its pictures private like the FTD sources.
 */
export const BENCH_JOB_GAME_ID = '_bench'

/** The benchmark's job pictures are removals from private FTD masters: the whole prefix is private. */
export const BENCH_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: BENCH_JOB_GAME_ID,
  publicTypePrefixes: [],
}

/**
 * Change outside the boxes above this share means production would composite the result: keep the
 * measured change in the grown boxes, paste it onto the untouched base (the promoted FLUX sets' p90
 * unclaimed share). Shown, never failed on.
 */
export const BENCH_COMPOSITE_LEAKAGE = 0.03

/** A frame whose drift is above this share moved or rescaled: `editDrifted` (regions.ts MAX_OUTSIDE_CHANGE). */
export const BENCH_MAX_DRIFT = 0.2

/**
 * A mode's reference: the global default of the mode's role (model-benchmark.md, "Models"), read
 * live from the model roles, with when it was last set and by whom.
 */
export type BenchReference = {
  readonly modelId: string
  readonly role: 'remove' | 'change' | 'generate'
  /** When the default was last set (ISO). */
  readonly since: string
  readonly by: string
}

/** A generated base passes at or above the medium clutter floor (`difficulty.ts` MIN_BASE_CLUTTER). */
export const BENCH_MIN_CLUTTER = 0.13
/** A generated base passes with at least this many distinct scene elements (`scene.ts` MEDIUM_FLOOR). */
export const BENCH_MIN_ELEMENTS = 20
/** A generated base passes when its shorter side is at least this many pixels. */
export const BENCH_MIN_SIDE = 768

/** Longest instruction, reason or note accepted, in characters. */
export const BENCH_MAX_TEXT = 500
/** Longest prompt of a generate case, in characters. */
export const BENCH_MAX_PROMPT = 4000
/** Longest reasoning of a decision, in characters. */
export const BENCH_MAX_REASONING = 8000

/** Ids of cases and models: lowercase slugs. */
export const BENCH_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{0,63}$/

export type BenchRect = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export type BenchBox = {
  readonly id: string
  readonly box: BenchRect
  /** What a model is told for this box. */
  readonly instruction: string
  /** The change a reviewer should see, in a few words. */
  readonly expect: string
}

/** Where a public benchmark prompt was taken from (generate cases only). */
export type BenchPromptSource = {
  readonly url: string
  readonly author: string | null
}

export type BenchCase = {
  readonly id: string
  readonly version: string
  readonly mode: BenchMode
  readonly tier: BenchTier
  readonly baseKind: BenchBaseKind
  readonly title: string
  /** Where the case came from (a lab scene id), for provenance. */
  readonly source: string
  readonly width: number
  readonly height: number
  /** Removal and edit: one to three boxes. Generate: none. */
  readonly boxes: ReadonlyArray<BenchBox>
  /** Generate: the prompt, verbatim, for the benchmark only. Removal and edit: null. */
  readonly prompt: string | null
  /** Generate: the public source of the prompt, or null for one of our own briefs. */
  readonly promptSource: BenchPromptSource | null
  readonly sortOrder: number
}

export type BenchModel = {
  readonly id: string
  readonly label: string
  readonly provider: string
  readonly route: BenchRoute
  readonly modes: ReadonlyArray<BenchMode>
  readonly licence: string
  readonly usage: BenchUsage
  readonly availability: BenchAvailability
  /** Cost of one edit in US dollars, when known. */
  readonly priceUsd: number | null
  /** One line: what is missing, what the price is based on, any caveat. */
  readonly note: string
  /** The model's noise on "change nothing" cases, and the change threshold derived from it. */
  readonly noiseFloor: BenchNoiseFloor | null
  readonly sortOrder: number
}

/**
 * A model's noise floor, from identity controls ("change nothing" cases): the median and 99th
 * percentile of its difference from the base, and the change threshold its results are measured
 * with (never below the lab's WEAK_CHANGE).
 */
export type BenchNoiseFloor = {
  readonly p50: number
  readonly p99: number
  readonly threshold: number
  readonly controls: number
}

/** The lab's measurement of one box (`regions.ts` and `coordinates.ts`). */
export type BenchBoxMetrics = {
  readonly boxId: string
  /** `regions.ts` verdict: ok, tooSmall, spread, missing, boxRerendered, ... */
  readonly verdict: string
  readonly placed: boolean
  readonly changeStrength: number
  readonly coverage: number
  readonly iou: number
}

/** Removal and edit: the lab's measurement of the boxes and of everything outside them. */
export type BenchEditMetrics = {
  readonly kind: 'edit'
  readonly boxes: ReadonlyArray<BenchBoxMetrics>
  /** Share of the picture outside every (grown) box that changed: discarded by compositing. */
  readonly leakage: number
  /** `regions.ts` outsideChangeShare of the raw result: above BENCH_MAX_DRIFT the frame drifted. */
  readonly drift: number
  /** Texture tell (grain ratio inside versus around), when measured. */
  readonly textureTell: number | null
}

/** Generate: the base's fitness for Find the Differences against our floors. */
export type BenchGenerateMetrics = {
  readonly kind: 'generate'
  readonly width: number
  readonly height: number
  /** `difficulty.ts` clutter (edge share of the whole picture). */
  readonly clutter: number
  /** Distinct scene elements counted by the reviewer, when counted. */
  readonly elementCount: number | null
  /** Named artefacts seen (garbled text, melted hands, tiling); empty when clean. */
  readonly artefacts: ReadonlyArray<string>
}

export type BenchMetrics = BenchEditMetrics | BenchGenerateMetrics

type BenchResultStatus = 'ok' | 'failed'

/** What the runner uploads for one model on one case. */
export type BenchResultInput = {
  readonly status: BenchResultStatus
  readonly error: string | null
  readonly metrics: BenchMetrics | null
  readonly costUsd: number | null
  readonly seconds: number | null
  /** Run details: seed, prompt hash, engine build. */
  readonly runInfo: Readonly<Record<string, string | number | boolean>>
  /** Removal and edit: the metrics of the colour-matched composite, when one was made. */
  readonly matchedMetrics: BenchEditMetrics | null
}

/** The pictures of a result: the raw output, the production composite, the colour-matched one. */
export const BENCH_VARIANTS = ['raw', 'composite', 'matched'] as const
export type BenchVariant = (typeof BENCH_VARIANTS)[number]

export type BenchResult = BenchResultInput & {
  readonly caseId: string
  readonly modelId: string
  /** Authenticated studio path of the produced picture, or null when it failed. */
  readonly imagePath: string | null
  /** The production composite (the result's change in the grown boxes on the untouched base). */
  readonly compositePath: string | null
  /** The colour-matched composite (tones fitted to the base inside each grown box). */
  readonly matchedPath: string | null
  readonly autoPass: boolean
  /** Auto pass of the colour-matched composite; null without one. */
  readonly matchedAutoPass: boolean | null
  readonly agentVerdict: BenchVerdict | null
  readonly agentReason: string | null
  readonly ownerVerdict: BenchVerdict | null
  readonly ownerNote: string | null
  readonly runAt: string
}

export type BenchDecision = {
  readonly mode: BenchMode
  readonly modelId: string
  readonly reasoning: string
  readonly decidedAt: string
}

export type BenchCaseView = BenchCase & {
  /** Authenticated studio path of the original picture; null for a generate case. */
  readonly originalPath: string | null
}

export type BenchBoard = {
  readonly version: string
  readonly cases: ReadonlyArray<BenchCaseView>
  readonly models: ReadonlyArray<BenchModel>
  readonly results: ReadonlyArray<BenchResult>
  readonly decisions: ReadonlyArray<BenchDecision>
  /** Each mode's reference, or null when its role has no global default. */
  readonly references: Readonly<Record<BenchMode, BenchReference | null>>
}

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

/**
 * Auto pass. Removal and edit, judged like production after compositing: every box measured ok
 * and placed, and the frame not drifted; change outside the boxes is composited away, not failed.
 * Generate: clutter at the medium floor, enough elements when counted, the size, no artefact.
 */
export const autoPassOf = (metrics: BenchMetrics | null): boolean => {
  if (metrics === null) return false
  if (metrics.kind === 'generate') {
    return (
      metrics.clutter >= BENCH_MIN_CLUTTER &&
      (metrics.elementCount === null || metrics.elementCount >= BENCH_MIN_ELEMENTS) &&
      Math.min(metrics.width, metrics.height) >= BENCH_MIN_SIDE &&
      metrics.artefacts.length === 0
    )
  }
  return (
    metrics.boxes.length > 0 &&
    metrics.boxes.every((box) => box.verdict === 'ok' && box.placed) &&
    metrics.drift <= BENCH_MAX_DRIFT
  )
}

export type BenchVerdictSource = 'owner' | 'agent' | 'auto'

/** The verdict that counts: Webber's, else the agent's, else the automatic one. */
export const passOf = (
  result: Pick<BenchResult, 'status' | 'ownerVerdict' | 'agentVerdict' | 'autoPass'>,
): { readonly passed: boolean; readonly source: BenchVerdictSource } => {
  if (result.ownerVerdict !== null) {
    return { passed: result.ownerVerdict === 'pass', source: 'owner' }
  }
  if (result.agentVerdict !== null) {
    return { passed: result.agentVerdict === 'pass', source: 'agent' }
  }
  return { passed: result.status === 'ok' && result.autoPass, source: 'auto' }
}

/** Whether the agent and Webber disagree on a result. */
export const verdictsDisagree = (
  result: Pick<BenchResult, 'ownerVerdict' | 'agentVerdict'>,
): boolean =>
  result.ownerVerdict !== null &&
  result.agentVerdict !== null &&
  result.ownerVerdict !== result.agentVerdict

export type BenchSummary = {
  readonly modelId: string
  readonly mode: BenchMode
  /** Cases of the mode in the benchmark. */
  readonly cases: number
  /** Cases the model has a result for. */
  readonly run: number
  readonly passed: number
  readonly autoPassed: number
  /** Auto passes of the colour-matched composites; null when no result has one. */
  readonly matchedAutoPassed: number | null
  readonly failedRuns: number
  /** Results production would composite (change outside the boxes above the threshold). */
  readonly composited: number
  /** Results whose frame drifted (`editDrifted`): a hard fail. */
  readonly drifted: number
  readonly disagreements: number
  readonly totalCostUsd: number
  /** Total cost divided by passes; null without a pass. */
  readonly costPerPassUsd: number | null
  readonly meanSeconds: number | null
}

/** One model's standing in one mode, over the cases of that mode. */
export const summariseModel = (
  modelId: string,
  mode: BenchMode,
  cases: ReadonlyArray<Pick<BenchCase, 'id' | 'mode'>>,
  results: ReadonlyArray<BenchResult>,
): BenchSummary => {
  const caseIds = new Set(cases.filter((item) => item.mode === mode).map((item) => item.id))
  const own = results.filter((result) => result.modelId === modelId && caseIds.has(result.caseId))
  const passed = own.filter((result) => passOf(result).passed).length
  const totalCostUsd = sumBy(own, (result) => result.costUsd ?? 0)
  const timed = own.filter((result) => result.seconds !== null)
  return {
    modelId,
    mode,
    cases: caseIds.size,
    run: own.length,
    passed,
    autoPassed: own.filter((result) => result.autoPass).length,
    matchedAutoPassed: own.some((result) => result.matchedAutoPass !== null)
      ? own.filter((result) => result.matchedAutoPass === true).length
      : null,
    failedRuns: own.filter((result) => result.status === 'failed').length,
    composited: own.filter(
      (result) =>
        result.metrics?.kind === 'edit' && result.metrics.leakage > BENCH_COMPOSITE_LEAKAGE,
    ).length,
    drifted: own.filter(
      (result) => result.metrics?.kind === 'edit' && result.metrics.drift > BENCH_MAX_DRIFT,
    ).length,
    disagreements: own.filter(verdictsDisagree).length,
    totalCostUsd,
    costPerPassUsd: passed > 0 ? totalCostUsd / passed : null,
    meanSeconds:
      timed.length > 0 ? sumBy(timed, (result) => result.seconds ?? 0) / timed.length : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Validation (the worker's trust boundary; the runner validates before it uploads)
// ---------------------------------------------------------------------------------------------

/** The metrics kind a case's mode measures. */
export const metricsKindOf = (mode: BenchMode): BenchMetrics['kind'] =>
  mode === 'generate' ? 'generate' : 'edit'

/** R2 key of a case's original picture. */
export const benchOriginalKey = (version: string, caseId: string): string =>
  `findTheDifferences/bench/${version}/cases/${caseId}/original.webp`

/** R2 key of a model's picture for a case: the raw output, or one of its composites. */
export const benchResultKey = (
  version: string,
  caseId: string,
  modelId: string,
  variant: BenchVariant = 'raw',
): string =>
  `findTheDifferences/bench/${version}/results/${caseId}/${modelId}${variant === 'raw' ? '' : `.${variant}`}.webp`
