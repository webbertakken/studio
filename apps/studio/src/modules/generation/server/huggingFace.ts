import { Codec, requireDecodedBody, requireOk, messageOf } from '../../../shared/kernel'
import { Text } from '../../../shared/kernel'
/**
 * Resolve a HuggingFace link into a `studioModels` row the local worker can actually download and
 * run. Two input shapes are supported:
 *
 *   1. A direct file link  — `…/<org>/<repo>/(blob|resolve)/<rev>/<path/to/model.safetensors>`
 *      → a single-file model is built immediately (no network).
 *   2. A repo link         — `…/<org>/<repo>` (optionally `/tree/<rev>`)
 *      → the HF model API is queried for weight files; exactly one match is used, otherwise a clear
 *        error lists the candidates so the operator can paste the specific file link.
 *
 * A single pasted weight file is registered as a full checkpoint (role `model`) on the `sd-cpp`
 * engine — the standalone-runnable case for stable-diffusion.cpp. Multi-file models (separate
 * diffusion-model + text-encoder + VAE) are added/edited through the registry editor.
 */

/** A parsed reference into a HuggingFace repo (and optionally a file within it). */
type HuggingFaceRef = {
  readonly org: string
  readonly repo: string
  readonly rev: string
  /** Path to a file within the repo, when the URL pointed at one. */
  readonly filePath?: string | undefined
}

type ParseResult =
  | { readonly ok: true; readonly value: HuggingFaceRef }
  | { readonly ok: false; readonly error: string }

const WEIGHT_EXTENSIONS = ['.safetensors', '.gguf', '.ckpt'] as const

/** True for a file that is a model weight (the kind the worker downloads + runs). */
export function isWeightFile(filename: string): boolean {
  const lower = filename.toLowerCase()
  return WEIGHT_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

/** Last path segment of a file path. */
export function baseName(filePath: string): string {
  const segments = filePath.split('/').filter(Boolean)
  return segments[segments.length - 1] ?? filePath
}

/**
 * Parse a HuggingFace URL (or bare `org/repo[/…]`) into a `HuggingFaceRef`. Pure — no network.
 */
export function parseHuggingFaceUrl(input: string): ParseResult {
  const trimmed = input.trim()
  if (trimmed === '') return { ok: false, error: 'paste a HuggingFace URL' }

  // Strip scheme + known hosts, and any query/hash, leaving `org/repo/...`.
  let path = trimmed.replace(/[?#].*$/, '')
  path = path.replace(/^https?:\/\//i, '')
  path = path.replace(/^(www\.)?(huggingface\.co|hf\.co)\//i, '')
  // A leftover host means it was a non-HF URL.
  if (/^[^/]+\.[^/]+\//.test(path) && !path.startsWith('/')) {
    // e.g. "example.com/foo" — reject; HF hosts were already stripped above.
    return { ok: false, error: 'not a huggingface.co URL' }
  }
  const segments = path.split('/').filter(Boolean)
  if (segments.length < 2) {
    return { ok: false, error: 'expected a huggingface.co/<org>/<repo> URL' }
  }

  const [org, repository, marker, rev, ...rest] = segments
  // The `segments.length < 2` guard above proves the first two are present.
  if (org === undefined || repository === undefined) {
    return { ok: false, error: 'expected a huggingface.co/<org>/<repo> URL' }
  }
  if (marker === 'blob' || marker === 'resolve' || marker === 'tree') {
    const resolvedRev = Text.nonEmpty(rev) ?? 'main'
    const filePath = rest.join('/') || undefined
    return { ok: true, value: { org, repo: repository, rev: resolvedRev, filePath } }
  }
  // Bare repo (possibly with trailing junk we ignore).
  return { ok: true, value: { org, repo: repository, rev: 'main' } }
}

/** Build the direct download URL for a file in a repo. */
export function resolveDownloadUrl(
  ref: Required<Pick<HuggingFaceRef, 'org' | 'repo' | 'rev'>>,
  filePath: string,
): string {
  return `https://huggingface.co/${ref.org}/${ref.repo}/resolve/${ref.rev}/${filePath}`
}

/** Stable, slug-safe model id derived from the repo + weight filename. */
export function huggingFaceModelId(repository: string, filename: string): string {
  const stem = filename.replace(/\.(safetensors|gguf|ckpt)$/i, '')
  const slug = `${repository}-${stem}`
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return slug || 'huggingface-model'
}

/**
 * The `studioModels` input shape produced from a HuggingFace ref. Mirrors the model registry's
 * `ModelInput`; the models route validates + persists it through its existing pipeline.
 */
type HuggingFaceModelDraft = {
  readonly id: string
  readonly displayName: string
  readonly kind: 'image'
  readonly engine: 'sd-cpp'
  readonly vramGbEstimate: number
  readonly description: string
  readonly files: ReadonlyArray<{
    readonly role: 'model'
    readonly url: string
    readonly filename: string
  }>
  readonly cliDefaults: {
    readonly cfgScale: number
    readonly steps: number
    readonly width: number
    readonly height: number
    readonly samplingMethod: string
  }
  readonly supportedFields: readonly string[]
  readonly exposedFields: readonly string[]
  readonly defaultSettings: Record<string, never>
  readonly enabled: boolean
}

const DEFAULT_SUPPORTED_FIELDS = [
  'prompt',
  'negativePrompt',
  'initImage',
  'denoise',
  'cfgScale',
  'samplingMethod',
  'steps',
  'seed',
  'widthHeight',
  'ext',
] as const

const DEFAULT_EXPOSED_FIELDS = [
  'prompt',
  'negativePrompt',
  'initImage',
  'denoise',
  'widthHeight',
  'ext',
] as const

/** Build a single-file image model draft from a ref + chosen weight file. Pure. */
export function buildHuggingFaceModelDraft(
  ref: HuggingFaceRef,
  filePath: string,
  options: { displayName?: string | undefined; vramGbEstimate?: number | undefined } = {},
): HuggingFaceModelDraft {
  const filename = baseName(filePath)
  return {
    id: huggingFaceModelId(ref.repo, filename),
    displayName: Text.nonEmpty(options.displayName?.trim()) ?? `${ref.repo} (${filename})`,
    kind: 'image',
    engine: 'sd-cpp',
    vramGbEstimate: options.vramGbEstimate ?? 8,
    description: `Imported from huggingface.co/${ref.org}/${ref.repo} (${ref.rev}).`,
    files: [
      {
        role: 'model',
        url: resolveDownloadUrl(ref, filePath),
        filename,
      },
    ],
    cliDefaults: { cfgScale: 1, steps: 20, width: 1024, height: 1024, samplingMethod: 'euler' },
    supportedFields: [...DEFAULT_SUPPORTED_FIELDS],
    exposedFields: [...DEFAULT_EXPOSED_FIELDS],
    defaultSettings: {},
    enabled: true,
  }
}

/** A repo revision as the model API answers it: its files, each named by `rfilename`. */
const REPOSITORY_FILES = Codec.object({
  siblings: Codec.withDefault(Codec.array(Codec.object({ rfilename: Codec.unknown })), () => []),
})

/**
 * List the weight files in a HuggingFace repo via its model API. `fetchImpl` is injected so the
 * resolver is testable without network. Returns the repo-relative file paths.
 */
async function listRepositoryWeightFiles(
  ref: Pick<HuggingFaceRef, 'org' | 'repo' | 'rev'>,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const url = `https://huggingface.co/api/models/${ref.org}/${ref.repo}/revision/${encodeURIComponent(ref.rev)}`
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } })
  const body = await requireDecodedBody(
    requireOk(response, `HuggingFace API for ${ref.org}/${ref.repo}`),
    REPOSITORY_FILES,
    `HuggingFace API for ${ref.org}/${ref.repo}`,
  )
  const files = body.siblings
    .map((sibling) => (typeof sibling.rfilename === 'string' ? sibling.rfilename : null))
    .filter((name): name is string => name !== null)
  return files.filter(isWeightFile)
}

type ResolveResult =
  | { readonly ok: true; readonly draft: HuggingFaceModelDraft }
  | { readonly ok: false; readonly status: 400 | 404 | 502; readonly error: string }

/**
 * Resolve a pasted HuggingFace link into a model draft. Direct file links resolve offline; repo
 * links query the API for a single weight file (erroring with candidates when ambiguous).
 */
export async function resolveHuggingFaceModel(
  input: string,
  options: {
    displayName?: string | undefined
    vramGbEstimate?: number | undefined
    fetchImpl?: typeof fetch | undefined
  } = {},
): Promise<ResolveResult> {
  const parsed = parseHuggingFaceUrl(input)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const ref = parsed.value

  if (ref.filePath) {
    if (!isWeightFile(ref.filePath)) {
      return {
        ok: false,
        status: 400,
        error: `"${baseName(ref.filePath)}" is not a model weight (.safetensors / .gguf / .ckpt)`,
      }
    }
    return { ok: true, draft: buildHuggingFaceModelDraft(ref, ref.filePath, options) }
  }

  let weightFiles: string[]
  try {
    weightFiles = await listRepositoryWeightFiles(ref, options.fetchImpl)
  } catch (error) {
    return {
      ok: false,
      status: 502,
      error: messageOf(error, 'failed to query HuggingFace'),
    }
  }

  if (weightFiles.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `no weight files found in ${ref.org}/${ref.repo}`,
    }
  }
  if (weightFiles.length > 1) {
    const sample = weightFiles.slice(0, 8).join(', ')
    return {
      ok: false,
      status: 400,
      error: `repo has multiple weight files — paste the specific file link. Candidates: ${sample}`,
    }
  }
  const [weightFile] = weightFiles
  if (weightFile === undefined) {
    return { ok: false, status: 400, error: 'repo has no weight files' }
  }
  return { ok: true, draft: buildHuggingFaceModelDraft(ref, weightFile, options) }
}
