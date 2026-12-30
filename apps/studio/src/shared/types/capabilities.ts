/**
 * Capability slug catalogue.
 *
 * Single source of truth for which fields each generation kind can
 * carry on the wire.  Slugs appear in three places:
 *
 *  1. The Rust worker mirrors them as per-kind `Capability` enums
 *     (`studio-worker/src/types.rs`).  Wire spelling is identical
 *     (lowerCamelCase) so the contract tests on both sides exercise
 *     the same strings.
 *  2. The studio's model + profile + per-game settings UIs render
 *     check-boxes / inputs keyed by these slugs.  A model declares
 *     `supportedFields ⊇ exposedFields`; a profile declares
 *     `requiredFields`; a per-game override map is keyed by these
 *     slugs.  Compatibility predicate:
 *     `profile.requiredFields ⊆ model.exposedFields`.
 *  3. The orchestrator's offer composer translates the resolved
 *     `(profile, model, overrides)` triple into a populated
 *     `WorkerTaskPayload` whose fields correspond 1:1 to the slugs
 *     listed here.
 *
 * Adding a capability:
 *   - add it to the typed union for that kind;
 *   - add it to the matching `ALL_*_CAPABILITIES` array (order matters
 *     for the on-screen check-box list);
 *   - extend `WorkerTaskPayload[kind]` with the corresponding optional
 *     wire field.
 *
 * The vitest spec next to this file enforces that every array
 * exhaustively covers its union, contains no duplicates, and that the
 * type guards correctly narrow.
 */
import type { WorkerTaskKind } from './worker'

// ---------------------------------------------------------------------------
// Per-kind capability unions
// ---------------------------------------------------------------------------

export type ImageCapability =
  | 'prompt'
  | 'negativePrompt'
  | 'initImage'
  | 'refImage'
  | 'denoise'
  | 'cfgScale'
  | 'steps'
  | 'samplingMethod'
  | 'seed'
  | 'widthHeight'
  | 'ext'
  | 'options'

export type LlmCapability =
  | 'messages'
  | 'system'
  | 'temperature'
  | 'topP'
  | 'maxTokens'
  | 'stop'
  | 'jsonSchema'
  | 'tools'
  | 'reasoning'
  /** Pictures the model reads with the messages (a vision model's image inputs). */
  | 'images'

export type AudioSttCapability =
  | 'inputUrl'
  | 'language'
  | 'translate'
  | 'prompt'
  | 'vad'
  | 'timestamps'

export type AudioTtsCapability = 'text' | 'voice' | 'speed' | 'language' | 'ext'

export type VideoCapability =
  | 'prompt'
  | 'negativePrompt'
  | 'initImage'
  | 'seconds'
  | 'fps'
  | 'widthHeight'
  | 'ext'

/** A picture-to-3D model's inputs: the picture, the seed of its sampling and, for a chain, its parameters as options. */
export type MeshCapability = 'image' | 'seed' | 'options'

/** A model conversion's inputs: the source model, the converter's opset, the gate set, its references. */
export type ModelConvertCapability = 'source' | 'opset' | 'gateSet' | 'references'

/** A picture-to-SVG model's inputs: the picture, and the temperature of its sampling. */
export type SvgCapability = 'image' | 'temperature'

/** A sound model's inputs: the words, the length, the seed, a loop and the format. */
export type SoundCapability = 'prompt' | 'seconds' | 'seed' | 'loop' | 'ext'

/** A music model's inputs: the description and lyrics, the length, the seed, a score to follow, the plan's tempo,
 * key and metre, a loop, the format, and its parameters as options (`modelParameters.ts`). */
export type MusicCapability =
  | 'caption'
  | 'lyrics'
  | 'duration'
  | 'seed'
  | 'score'
  | 'bpm'
  | 'keyscale'
  | 'timesignature'
  | 'loop'
  | 'ext'
  | 'options'

/** A judge's inputs: what the takes are for, what to listen for, captions to compare them with, and notes. */
export type AudioJudgeCapability = 'brief' | 'questions' | 'captions' | 'takes' | 'notes'

/** Discriminated by `kind`; narrows to that kind's typed union. */
type CapabilityFor<K extends WorkerTaskKind> = K extends 'image'
  ? ImageCapability
  : K extends 'llm'
    ? LlmCapability
    : K extends 'audio_stt'
      ? AudioSttCapability
      : K extends 'audio_tts'
        ? AudioTtsCapability
        : K extends 'video'
          ? VideoCapability
          : K extends 'mesh'
            ? MeshCapability
            : K extends 'svg'
              ? SvgCapability
              : K extends 'model_convert'
                ? ModelConvertCapability
                : K extends 'sound'
                  ? SoundCapability
                  : K extends 'music'
                    ? MusicCapability
                    : K extends 'audio_judge'
                      ? AudioJudgeCapability
                      : never

/** Convenience: union of every slug across every kind. */

// ---------------------------------------------------------------------------
// Runtime catalogues
//
// Order in each array drives the order of check-boxes / inputs in the
// settings UI, so prompt-shaped fields go first, knobs in the middle,
// output-shape fields last.
// ---------------------------------------------------------------------------

export const ALL_IMAGE_CAPABILITIES = [
  'prompt',
  'negativePrompt',
  'initImage',
  'refImage',
  'denoise',
  'cfgScale',
  'samplingMethod',
  'steps',
  'seed',
  'widthHeight',
  'ext',
  'options',
] as const satisfies readonly ImageCapability[]

export const ALL_LLM_CAPABILITIES = [
  'messages',
  'system',
  'temperature',
  'topP',
  'maxTokens',
  'stop',
  'jsonSchema',
  'tools',
  'reasoning',
  'images',
] as const satisfies readonly LlmCapability[]

export const ALL_AUDIO_STT_CAPABILITIES = [
  'inputUrl',
  'language',
  'translate',
  'prompt',
  'vad',
  'timestamps',
] as const satisfies readonly AudioSttCapability[]

export const ALL_AUDIO_TTS_CAPABILITIES = [
  'text',
  'voice',
  'speed',
  'language',
  'ext',
] as const satisfies readonly AudioTtsCapability[]

export const ALL_VIDEO_CAPABILITIES = [
  'prompt',
  'negativePrompt',
  'initImage',
  'seconds',
  'fps',
  'widthHeight',
  'ext',
] as const satisfies readonly VideoCapability[]

export const ALL_MESH_CAPABILITIES = [
  'image',
  'seed',
  'options',
] as const satisfies readonly MeshCapability[]

export const ALL_SVG_CAPABILITIES = [
  'image',
  'temperature',
] as const satisfies readonly SvgCapability[]

export const ALL_MODEL_CONVERT_CAPABILITIES = [
  'source',
  'opset',
  'gateSet',
  'references',
] as const satisfies readonly ModelConvertCapability[]

export const ALL_SOUND_CAPABILITIES = [
  'prompt',
  'seconds',
  'seed',
  'loop',
  'ext',
] as const satisfies readonly SoundCapability[]

export const ALL_MUSIC_CAPABILITIES = [
  'caption',
  'lyrics',
  'duration',
  'seed',
  'score',
  'bpm',
  'keyscale',
  'timesignature',
  'loop',
  'ext',
  'options',
] as const satisfies readonly MusicCapability[]

export const ALL_AUDIO_JUDGE_CAPABILITIES = [
  'brief',
  'questions',
  'captions',
  'takes',
  'notes',
] as const satisfies readonly AudioJudgeCapability[]

/**
 * Catalogue keyed by `WorkerTaskKind`.  Settings UIs read this when
 * they need to render a kind-specific capability check-list.
 */
export const CAPABILITY_REGISTRY: {
  readonly [K in WorkerTaskKind]: readonly CapabilityFor<K>[]
} = {
  image: ALL_IMAGE_CAPABILITIES,
  llm: ALL_LLM_CAPABILITIES,
  audio_stt: ALL_AUDIO_STT_CAPABILITIES,
  audio_tts: ALL_AUDIO_TTS_CAPABILITIES,
  video: ALL_VIDEO_CAPABILITIES,
  mesh: ALL_MESH_CAPABILITIES,
  svg: ALL_SVG_CAPABILITIES,
  model_convert: ALL_MODEL_CONVERT_CAPABILITIES,
  sound: ALL_SOUND_CAPABILITIES,
  music: ALL_MUSIC_CAPABILITIES,
  audio_judge: ALL_AUDIO_JUDGE_CAPABILITIES,
}

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

export function imageCapabilities(): readonly ImageCapability[] {
  return CAPABILITY_REGISTRY.image
}
export function llmCapabilities(): readonly LlmCapability[] {
  return CAPABILITY_REGISTRY.llm
}
export function audioSttCapabilities(): readonly AudioSttCapability[] {
  return CAPABILITY_REGISTRY.audio_stt
}
export function audioTtsCapabilities(): readonly AudioTtsCapability[] {
  return CAPABILITY_REGISTRY.audio_tts
}
export function videoCapabilities(): readonly VideoCapability[] {
  return CAPABILITY_REGISTRY.video
}
export function meshCapabilities(): readonly MeshCapability[] {
  return CAPABILITY_REGISTRY.mesh
}
export function svgCapabilities(): readonly SvgCapability[] {
  return CAPABILITY_REGISTRY.svg
}

export function capabilitiesForKind<K extends WorkerTaskKind>(
  kind: K,
): readonly CapabilityFor<K>[] {
  return CAPABILITY_REGISTRY[kind]
}

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

function makeGuard<T extends string>(slugs: readonly T[]): (slug: unknown) => slug is T {
  const set: ReadonlySet<string> = new Set(slugs)
  return (slug: unknown): slug is T => typeof slug === 'string' && set.has(slug)
}

export const isImageCapability = makeGuard<ImageCapability>(ALL_IMAGE_CAPABILITIES)
export const isLlmCapability = makeGuard<LlmCapability>(ALL_LLM_CAPABILITIES)
export const isAudioSttCapability = makeGuard<AudioSttCapability>(ALL_AUDIO_STT_CAPABILITIES)
export const isAudioTtsCapability = makeGuard<AudioTtsCapability>(ALL_AUDIO_TTS_CAPABILITIES)
export const isVideoCapability = makeGuard<VideoCapability>(ALL_VIDEO_CAPABILITIES)
export const isMeshCapability = makeGuard<MeshCapability>(ALL_MESH_CAPABILITIES)
export const isSvgCapability = makeGuard<SvgCapability>(ALL_SVG_CAPABILITIES)
export const isModelConvertCapability = makeGuard<ModelConvertCapability>(
  ALL_MODEL_CONVERT_CAPABILITIES,
)
export const isSoundCapability = makeGuard<SoundCapability>(ALL_SOUND_CAPABILITIES)
export const isMusicCapability = makeGuard<MusicCapability>(ALL_MUSIC_CAPABILITIES)
export const isAudioJudgeCapability = makeGuard<AudioJudgeCapability>(ALL_AUDIO_JUDGE_CAPABILITIES)

/** A kind the switch below does not handle fails to compile; one arriving at runtime matches nothing. */
function unhandledKind(_kind: never): false {
  return false
}

/** Discriminated guard — narrows to the right union by kind. */
export function isCapabilityFor<K extends WorkerTaskKind>(
  kind: K,
  slug: unknown,
): slug is CapabilityFor<K> {
  switch (kind) {
    case 'image':
      return isImageCapability(slug)
    case 'llm':
      return isLlmCapability(slug)
    case 'audio_stt':
      return isAudioSttCapability(slug)
    case 'audio_tts':
      return isAudioTtsCapability(slug)
    case 'video':
      return isVideoCapability(slug)
    case 'mesh':
      return isMeshCapability(slug)
    case 'svg':
      return isSvgCapability(slug)
    case 'model_convert':
      return isModelConvertCapability(slug)
    case 'sound':
      return isSoundCapability(slug)
    case 'music':
      return isMusicCapability(slug)
    case 'audio_judge':
      return isAudioJudgeCapability(slug)
    default:
      return unhandledKind(kind)
  }
}

// ---------------------------------------------------------------------------
// Set helpers — used by the compatibility check
// `profile.requiredFields ⊆ model.exposedFields`.
// ---------------------------------------------------------------------------

/** True iff every slug in `subset` appears in `superset`. */
export function isSubset(subset: readonly string[], superset: readonly string[]): boolean {
  return new Set(subset).isSubsetOf(new Set(superset))
}

/** The slugs in `subset` that are NOT in `superset`. Order-preserving. */
export function missingFrom(subset: readonly string[], superset: readonly string[]): string[] {
  const sup = new Set(superset)
  return subset.filter((slug) => !sup.has(slug))
}
