/**
 * Resolver that layers per-game D1 settings on top of the manifest
 * defaults when composing the image task payload for an offer.
 *
 * Layering precedence (lowest → highest):
 *   1. Manifest defaults baked into `GraphicsJob`
 *      (`defaultNegativePrompt`, `defaultDenoise`, `defaultWidth`,
 *      `defaultHeight`).
 *   2. The studio's `studioModels.defaultSettingsJson` for the
 *      chosen model (if any).
 *   3. The `studioTaskProfiles.settingsJson` for the chosen profile
 *      (if any).
 *   4. The `studioGameSettings.overridesJson` for
 *      `(gameId, profileKey)` (operator overrides — the highest).
 *
 * If no `(gameId, profileKey)` row exists, the manifest defaults
 * stand.  Pure: passes D1 in via `database`, no env / no R2 calls
 * (the public asset URL is derived from `requestUrl`).
 */
import { isPlainObject } from '../../../shared/kernel'
import { and, eq } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioGameSettings, studioModels, studioTaskProfiles } from '../../../server/db/graphicsSchema'
import type { GraphicsJob } from '../../../shared/games/types'
import type { WorkerImageTaskPayload } from '../../../shared/types/worker'
import { buildImageTask, buildPublicLatestUrl } from './imageTaskBuilder'

/** Overrides that can land on an image task payload, keyed by capability slug. */
type ImageOverrides = {
  prompt?: string
  negativePrompt?: string
  initImageUrl?: string
  denoise?: number
  cfgScale?: number
  samplingMethod?: string
  seed?: number
  width?: number
  height?: number
  steps?: number
  ext?: string
}

type LayeredSettings = ImageOverrides

/** Parse a JSON string into a plain object; return `{}` on any failure. */
function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return isPlainObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Subset the loose record down to the typed overrides shape. */
function asImageOverrides(record: Record<string, unknown>): ImageOverrides {
  const out: ImageOverrides = {}
  if (typeof record.prompt === 'string') out.prompt = record.prompt
  if (typeof record.negativePrompt === 'string') out.negativePrompt = record.negativePrompt
  if (typeof record.initImageUrl === 'string') out.initImageUrl = record.initImageUrl
  if (typeof record.denoise === 'number') out.denoise = record.denoise
  if (typeof record.cfgScale === 'number') out.cfgScale = record.cfgScale
  if (typeof record.samplingMethod === 'string') out.samplingMethod = record.samplingMethod
  if (typeof record.seed === 'number') out.seed = record.seed
  if (typeof record.width === 'number') out.width = record.width
  if (typeof record.height === 'number') out.height = record.height
  if (typeof record.steps === 'number') out.steps = record.steps
  if (typeof record.ext === 'string') out.ext = record.ext
  return out
}

/** Lower-precedence wins are overwritten by higher-precedence ones. */
function mergeLayers(...layers: ImageOverrides[]): LayeredSettings {
  return layers.reduce<LayeredSettings>(
    (accumulator, layer) => Object.assign(accumulator, layer),
    {},
  )
}

/**
 * Result of resolving a game-settings row for one job:
 *   - the merged layers ready to be sprinkled onto the task payload;
 *   - the chosen modelId (so the orchestrator writes it onto the row).
 * `null` when no per-game settings row exists for `(gameId, profileKey)`.
 */
type ResolvedGameBinding = {
  readonly modelId: string | null
  readonly settings: LayeredSettings
}

/**
 * Load the layered settings for `(gameId, profileKey)`.  Returns
 * `null` when no per-game row exists; callers fall back to the
 * manifest-only path then.
 */
export async function loadResolvedGameBinding(
  database: GraphicsDatabase,
  gameId: string,
  profileKey: string,
): Promise<ResolvedGameBinding | null> {
  const settingsRow = await database
    .select()
    .from(studioGameSettings)
    .where(
      and(eq(studioGameSettings.gameId, gameId), eq(studioGameSettings.profileKey, profileKey)),
    )
    .get()
  if (!settingsRow) return null

  // Per-game overrides — operator-set in the Per-game panel.
  const overrides = asImageOverrides(parseJsonObject(settingsRow.overridesJson))

  // Profile-level defaults — operator-set in the Profiles panel.
  const profileRow = await database
    .select()
    .from(studioTaskProfiles)
    .where(eq(studioTaskProfiles.id, settingsRow.profileId))
    .get()
  const profileSettings = profileRow
    ? asImageOverrides(parseJsonObject(profileRow.settingsJson))
    : {}

  // Chosen model: per-game row wins; fall back to the profile's default.
  const modelId = settingsRow.modelId ?? profileRow?.defaultModelId ?? null

  // Model-level defaults — operator-set in the Models panel.
  let modelSettings: ImageOverrides = {}
  if (modelId) {
    const modelRow = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, modelId))
      .get()
    if (modelRow) modelSettings = asImageOverrides(parseJsonObject(modelRow.defaultSettingsJson))
  }

  return {
    modelId,
    settings: mergeLayers(modelSettings, profileSettings, overrides),
  }
}

/**
 * Build the image task payload with the full layering applied.
 * When a per-game settings row is missing the manifest-only path
 * (via `imageTaskBuilder.buildImageTask`) is used unchanged.
 */
export async function buildResolvedImageTask(
  database: GraphicsDatabase,
  gameId: string,
  job: GraphicsJob,
  prompt: string,
  requestUrl: string,
): Promise<{ task: WorkerImageTaskPayload; modelId: string | null }> {
  const baseTask = buildImageTask(job, prompt, requestUrl)
  const profileKey = job.profileKey ?? 'default'
  // Manifest-only path when no per-game row is configured.
  const binding = await loadResolvedGameBinding(database, gameId, profileKey)
  if (!binding) return { task: baseTask, modelId: null }

  // Layer the operator-managed settings on top of the base task.
  // `initImageUrl` from the overrides is rare (operators usually
  // only override prompts / numeric knobs), but if set we resolve
  // bare asset paths to absolute URLs the same way the manifest
  // path does.
  const settings = binding.settings
  const resolvedInitImageUrl =
    settings.initImageUrl === undefined
      ? undefined
      : settings.initImageUrl.startsWith('http')
        ? settings.initImageUrl
        : buildPublicLatestUrl(requestUrl, settings.initImageUrl, job.ext)

  const layered: WorkerImageTaskPayload = {
    ...baseTask,
    ...(settings.prompt !== undefined ? { prompt: settings.prompt } : {}),
    ...(settings.negativePrompt !== undefined ? { negativePrompt: settings.negativePrompt } : {}),
    ...(resolvedInitImageUrl !== undefined ? { initImageUrl: resolvedInitImageUrl } : {}),
    ...(settings.denoise !== undefined ? { denoise: settings.denoise } : {}),
    ...(settings.cfgScale !== undefined ? { cfgScale: settings.cfgScale } : {}),
    ...(settings.samplingMethod !== undefined ? { samplingMethod: settings.samplingMethod } : {}),
    ...(settings.seed !== undefined ? { seed: settings.seed } : {}),
    ...(settings.width !== undefined ? { width: settings.width } : {}),
    ...(settings.height !== undefined ? { height: settings.height } : {}),
    ...(settings.steps !== undefined ? { steps: settings.steps } : {}),
    ...(settings.ext !== undefined ? { ext: settings.ext } : {}),
  }

  return { task: layered, modelId: binding.modelId }
}
