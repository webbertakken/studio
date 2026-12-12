/**
 * The model conversion contract (docs/specs/015-studio/model-conversion.md): a `model_convert` job
 * turns a published classifier into an ONNX file on a studio worker and scores it on a gate set.
 * The route that queues one, the `/complete` upload that stores its result, the offer that ships it
 * and the CLI that downloads it all read through these decoders, so the four never drift.
 */
import { Codec, type Decoded, type Decoder } from '../kernel'
import type { JobQueueStatus } from './worker'

/** The registry model every conversion job names (`engine: convert`, no files, no VRAM). */
export const MODEL_CONVERSION_MODEL_ID = 'tf2onnx'

/** The file a conversion uploads, stored as `application/octet-stream`. */
export const MODEL_CONVERSION_EXTENSION = 'onnx'

/** How ink maps to the model's input: ink 1.0 on 0.0, or ink 0.0 on 1.0. */
export const CONVERSION_POLARITIES = ['inkOnDark', 'darkOnLight'] as const
type ConversionPolarity = (typeof CONVERSION_POLARITIES)[number]

/**
 * Bounds a queued task must keep. Provenance: the spec's guesser gate is 100 drawings a word and 20
 * references; the caps keep one job's range reads (345 x 1000) and its report (100 references at
 * about 7.5 KB each, about 750 KB) inside a worker's patience and the report cap below.
 */
export const ModelConversionLimits = {
  /** Gate drawings per label, each one HTTP range read; safe range 1 to 1000. */
  maxDrawingsPerWord: 1000,
  /** Reference drawings in the report; safe range 0 to 100. */
  maxReferenceCount: 100,
  /** The gate's seed is a u32 on the worker, so it never wraps. */
  maxSeed: 0xff_ff_ff_ff,
  /**
   * The report rides in the job's `generationMeta` (a D1 text cell; D1 caps a row at 2 MB). 1 MiB
   * holds the largest report the task bounds allow, with room to spare.
   */
  maxReportBytes: 1024 * 1024,
} as const

/** `hf:<owner>/<repo>@<full commit sha>`: a revision is a commit, never a branch. */
const HUB_SOURCE = /^hf:[\dA-Za-z][\w.-]*\/[\dA-Za-z][\w.-]*@[\da-f]{40}$/
/** A file inside the repository: relative, without a `..` segment. */
const REPOSITORY_FILE = /^[\w.-]+(?:\/[\w.-]+)*$/
const SHA256_HEX = /^[\da-f]{64}$/

const hubSource = Codec.parsed(
  (value) => (typeof value === 'string' && HUB_SOURCE.test(value) ? value : null),
  'hf:<owner>/<repo>@<40-hex commit sha>',
)

const repositoryFile = Codec.parsed(
  (value) =>
    typeof value === 'string' &&
    REPOSITORY_FILE.test(value) &&
    !value.split('/').some((segment) => segment === '..')
      ? value
      : null,
  'a file path inside the repository',
)

const integerIn = (minimum: number, maximum: number): Decoder<number> =>
  Codec.wholeNumber(`an integer from ${minimum} to ${maximum}`, minimum, maximum)

const polarities = Codec.parsed(
  (value) => {
    if (!Array.isArray(value) || value.length === 0) return null
    const known = value.filter((entry): entry is ConversionPolarity =>
      CONVERSION_POLARITIES.some((polarity) => polarity === entry),
    )
    return known.length === value.length && new Set(known).size === known.length ? known : null
  },
  `one or both of ${CONVERSION_POLARITIES.join(', ')}, each once`,
)

const sha256Hex = Codec.parsed(
  (value) => (typeof value === 'string' && SHA256_HEX.test(value) ? value : null),
  'a lower-case hex sha256',
)

/** A `model_convert` task, exactly as the spec's "The job" states it. */
export const decodeModelConvertTask = Codec.object({
  kind: Codec.literal('model_convert'),
  source: hubSource,
  file: repositoryFile,
  labels: Codec.optional(repositoryFile),
  converter: Codec.literal('tf2onnx'),
  opset: integerIn(1, Number.MAX_SAFE_INTEGER),
  gateSet: Codec.object({
    dataset: Codec.literal('quickdraw-raw'),
    drawingsPerWord: integerIn(1, ModelConversionLimits.maxDrawingsPerWord),
    seed: integerIn(0, ModelConversionLimits.maxSeed),
  }),
  recipe: Codec.literal('quickdraw-issue-19'),
  polarities,
  referenceCount: integerIn(0, ModelConversionLimits.maxReferenceCount),
})

/** The worker's task payload for a conversion; mirrors `TaskKind::ModelConvert` on the Rust side. */
export type WorkerModelConvertTaskPayload = Decoded<typeof decodeModelConvertTask>

const accuracy = Codec.object({ top1: Codec.number, top5: Codec.number })

const tensor = Codec.object({
  name: Codec.string,
  shape: Codec.array(Codec.number),
  type: Codec.string,
})

/**
 * The conversion report the worker sends in `generationMeta`. The fields the studio and the CLI
 * act on are decoded; the CLI saves the report as the worker wrote it, references included.
 */
export const decodeConversionReport = Codec.object({
  kind: Codec.literal('model_convert'),
  sha256: sha256Hex,
  bytes: integerIn(0, Number.MAX_SAFE_INTEGER),
  source: Codec.string,
  file: Codec.string,
  converter: Codec.object({ name: Codec.string, version: Codec.string, opset: Codec.number }),
  runtime: Codec.object({ name: Codec.string, version: Codec.string }),
  input: tensor,
  output: tensor,
  labels: Codec.array(Codec.string),
  labelsMatchCategories: Codec.boolean,
  gate: Codec.object({
    dataset: Codec.string,
    seed: Codec.number,
    drawingsPerWord: Codec.number,
    drawings: Codec.number,
    recognised: Codec.number,
    recipe: Codec.string,
    accuracy: Codec.keyedPartial(
      CONVERSION_POLARITIES,
      Codec.object({ onnx: accuracy, source: accuracy, onnxRecognised: accuracy }),
    ),
  }),
})

export type ConversionReport = Decoded<typeof decodeConversionReport>

/** Whether a report describes the file it arrived with. */
export const ConversionReportCheck = {
  /** Null when the report names the file's digest and size, else what differs. */
  against: (
    report: ConversionReport,
    file: { readonly sha256: string; readonly bytes: number },
  ): string | null => {
    if (report.sha256 !== file.sha256) {
      return `the report's sha256 ${report.sha256} is not the file's ${file.sha256}`
    }
    if (report.bytes !== file.bytes) {
      return `the report's ${report.bytes} bytes are not the file's ${file.bytes}`
    }
    return null
  },
} as const

/** Lower-case letters, digits and inner hyphens, so a version is a safe file name. */
const VERSION_PREFIX = /^[\da-z][\da-z-]*$/
/** Hex digits of the sha256 a model version carries. */
const VERSION_DIGEST_LENGTH = 16

/** The name a shipped model goes by: `<prefix>-<first 16 hex of its sha256>`. */
export const ModelVersion = {
  isPrefix: (prefix: string): boolean => VERSION_PREFIX.test(prefix),
  of: (prefix: string, sha256: string): string =>
    `${prefix}-${sha256.slice(0, VERSION_DIGEST_LENGTH)}`,
} as const

/** Letters, digits, `_` and `-`: a game id that is one safe R2 key segment. */
const GAME_ID = /^[\w-]+$/

/** A game id a conversion is keyed by (`graphicsJobs.gameId`, the asset's first key segment). */
export const decodeConversionGameId = Codec.parsed(
  (value) => (typeof value === 'string' && GAME_ID.test(value) ? value : null),
  'a game id of letters, digits, _ and -',
)

/** Where a conversion's ONNX file is served: the public asset route, at its latest version. */
export const conversionAssetPath = (gameId: string, jobId: string): string =>
  `/api/v1/generation/assets/${gameId}/model_convert/${jobId}/latest.${MODEL_CONVERSION_EXTENSION}`

const JOB_QUEUE_STATUSES = [
  'pending',
  'queued',
  'claimed',
  'done',
  'failed',
] as const satisfies ReadonlyArray<JobQueueStatus>

/** What the conversion routes answer, decoded by the CLI. */
export const ModelConversionAnswer = {
  /** `POST /model-conversions`. */
  queued: Codec.object({
    conversion: Codec.object({ id: Codec.string, gameId: Codec.string, assetName: Codec.string }),
  }),
  /**
   * `GET /model-conversions/:id`. `report` is the worker's report as it sent it (null until done);
   * `assetPath` is set once the job is done.
   */
  status: Codec.object({
    conversion: Codec.object({
      id: Codec.string,
      gameId: Codec.string,
      status: Codec.oneOf(JOB_QUEUE_STATUSES),
      attempts: Codec.number,
      lastError: Codec.nullable(Codec.string),
      completedAt: Codec.nullable(Codec.string),
      assetPath: Codec.nullable(Codec.string),
      report: Codec.unknown,
    }),
  }),
} as const

export type ModelConversionStatus = Decoded<typeof ModelConversionAnswer.status>['conversion']
