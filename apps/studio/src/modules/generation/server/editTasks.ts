/**
 * Pure helpers for turning a photo set + selected instructions into a worker image-edit job.
 *
 * The studio enqueues an `image` task carrying the base image (`init_image_url`), a mask
 * (`mask_url`, white = the region to change) and a numbered edit brief. The local studio worker
 * runs a mask-guided image-to-image (inpainting) model to realise the changes.
 */

import type { WorkerTaskPayload } from '../../../shared'
import { JobSeed } from '../../../shared/types/jobSeed'
import { RemovalModel } from '../../../shared/types/removalModel'

/**
 * Recommended local models. Each id MUST be a seeded `studioModels` row (see the graphics
 * migrations + docs/STUDIO_MODELS.md) or the orchestrator refuses the offer.
 */
// Qwen-Image-Edit-2509 (Apache-2.0), seeded in 0023_seed_qwen_image_edit.sql. An instruction editor
// run via stable-diffusion.cpp reference/EDIT mode: it conditions on the pristine original
// (`refImageUrl`) + a plain edit instruction and far out-adheres the old SDXL-base mask-blend.
export const EDIT_MODEL = 'qwen-image-edit'
// LaMa (Apache-2.0), seeded in 0024_seed_lama_removal.sql. The object-removal engine for the
// 2-variant illusion: mask-constrained background reconstruction via the ONNX engine. Unlike the
// Qwen instruction editor it never regenerates the whole frame and never hallucinates a replacement,
// so it produces clean, drift-free difference pairs. Used for `remove` difference instructions.
export const REMOVAL_MODEL = RemovalModel.lama
// FLUX.2 klein 4B (Apache-2.0), seeded in 0041_seed_flux2_klein_removal.sql. A
// mask-free instruction edit: the worker regenerates the frame from the original with "remove the
// <object>", the studio re-aligns and clips it to the drawn (shadow- and halo-extended) region. One
// generate queues several seeded candidates (`RemovalModel.candidatesFor`); the author keeps one.
export const GENERATIVE_REMOVAL_MODEL = RemovalModel.flux2Klein
// Originals are normally author-uploaded; when the studio generates one it uses Z-Image-Turbo
// (Apache-2.0, seeded in 0017_seed_registry.sql), the same fast text-to-image model the rest of
// the studio ships with. `flux1-schnell` was never seeded, so it resolved to nothing.
export const ORIGINAL_MODEL = 'z-image-turbo-q4_k_m.gguf'

/**
 * Default negative prompt for the edit. Steers the model away from spurious frames / text /
 * watermarks that would read as extra "differences", and away from cartoonish output.
 */
export const EDIT_NEGATIVE_PROMPT =
  'blurry, low quality, low detail, deformed, distorted, artifacts, jpeg artifacts, watermark, ' +
  'signature, text, label, frame, border, cartoon, painting, illustration'

/** Realism cues appended to the author's instruction so the edit blends naturally with the scene. */
const EDIT_PROMPT_CUES = 'photorealistic, natural lighting, seamlessly integrated into the scene'

/**
 * Compose the edit instruction for Qwen-Image-Edit: the author's instruction (cleaned of extra
 * whitespace) followed by light realism cues. Qwen-Edit is instruction-tuned, so a clear directive
 * plus a blend hint works best — no SDXL-style quality-cue soup.
 */
export const composeInpaintPrompt = (instruction: string): string => {
  const cleaned = instruction.trim().replace(/\s+/g, ' ')
  return cleaned === '' ? EDIT_PROMPT_CUES : `${cleaned}. ${EDIT_PROMPT_CUES}`
}

/** An object's name without its leading article ("the red bicycle" → "red bicycle"), spaces collapsed. */
export const objectName = (object: string): string =>
  object
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(the|a|an) /i, '')

/**
 * The instruction a mask-free generative remover gets: the object by name, its shadow and
 * reflection with it, and nothing else touched. The object name comes from the region note.
 */
export const composeRemovalInstruction = (object: string): string => {
  const name = objectName(object)
  if (name === '') {
    throw new Error('Name the object to remove: a mask-free remover cannot guess it from the shape')
  }
  return `Remove the ${name} and its shadow and reflection. Keep everything else in the image exactly the same.`
}

/**
 * Largest edge (px) we ask the worker to generate at. SDXL VAE-encodes the init image, so a
 * full-resolution photo OOMs the GPU. Clamp the long edge here too (belt-and-braces alongside the
 * editor's upload downscale) so even photo sets uploaded at full size still generate; sd-cli
 * resizes the init + mask to these dims.
 */
const MAX_GENERATION_EDGE = 1024

/** Clamp dimensions to <= MAX_GENERATION_EDGE on the long edge, rounded to a multiple of 8. */
export const clampGenerationDims = (
  width: number,
  height: number,
): { width: number; height: number } => {
  const longEdge = Math.max(width, height)
  const scale = longEdge > MAX_GENERATION_EDGE ? MAX_GENERATION_EDGE / longEdge : 1
  const round8 = (value: number) => Math.max(64, Math.floor((value * scale) / 8) * 8)
  return { width: round8(width || 1024), height: round8(height || 768) }
}

type RemovalTaskInput = {
  readonly baseImageUrl: string
  readonly maskUrl: string
  readonly width: number
  readonly height: number
}

/**
 * Build the `image` task payload for a LaMa removal job. Unlike the Qwen edit task this uses
 * `initImageUrl` (not `refImageUrl`): the ONNX engine reconstructs the background under the white
 * `maskUrl` region and composites it onto the original. No prompt / negative / cfg — LaMa is a pure
 * remover, so `prompt` is the empty string the image-task type requires and the engine ignores it.
 */
export const buildRemovalTask = (input: RemovalTaskInput): WorkerTaskPayload => {
  const { width, height } = clampGenerationDims(input.width, input.height)
  return {
    kind: 'image',
    prompt: '',
    initImageUrl: input.baseImageUrl,
    maskUrl: input.maskUrl,
    width,
    height,
    ext: 'webp',
  }
}

/** The generative remover renders at sides that are multiples of this (FLUX.2 latents need it). */
const GENERATIVE_DIMENSION_MULTIPLE = 32

type GenerativeRemovalTaskInput = {
  readonly baseImageUrl: string
  /** What to remove, by name (the region note). */
  readonly object: string
  readonly width: number
  readonly height: number
  /** Sampler seed; a fresh one per job (`JobSeed.fresh`) makes a re-roll a new attempt. */
  readonly seed: number
}

/** `count` distinct fresh seeds, one per removal candidate, so no two candidates repeat an image. */
export const distinctRemovalSeeds = (
  count: number,
  nextSeed: () => number = JobSeed.fresh,
): number[] => {
  const seeds = new Set<number>()
  while (seeds.size < count) seeds.add(nextSeed())
  return [...seeds]
}

/**
 * Build the `image` task payload for a generative (FLUX.2 klein) removal: the original as the
 * reference, the removal instruction as the prompt, no mask (sd.cpp `-r --mask` edits decode
 * olive). The long edge is clamped like every edit and both sides floor to a multiple of 32; the
 * studio scales the result back onto the original when compositing.
 */
export const buildGenerativeRemovalTask = (
  input: GenerativeRemovalTaskInput,
): WorkerTaskPayload => {
  const longEdge = Math.max(input.width, input.height) || 1
  const scale = longEdge > MAX_GENERATION_EDGE ? MAX_GENERATION_EDGE / longEdge : 1
  const round = (value: number) =>
    Math.max(
      GENERATIVE_DIMENSION_MULTIPLE,
      Math.floor((value * scale) / GENERATIVE_DIMENSION_MULTIPLE) * GENERATIVE_DIMENSION_MULTIPLE,
    )
  return {
    kind: 'image',
    prompt: composeRemovalInstruction(input.object),
    refImageUrl: input.baseImageUrl,
    width: round(input.width || 1024),
    height: round(input.height || 768),
    seed: input.seed,
    ext: 'webp',
  }
}

/**
 * The removal task for the model the editor picked: the generative remover gets a mask-free
 * reference edit named after the object; every other model (LaMa) the masked removal. Throws when
 * the generative remover has no object name (`composeRemovalInstruction`).
 */
export const buildRemovalTaskFor = (
  model: string,
  input: RemovalTaskInput & { readonly object: string; readonly seed: number },
): WorkerTaskPayload =>
  RemovalModel.requiresObjectName(model)
    ? buildGenerativeRemovalTask({
        baseImageUrl: input.baseImageUrl,
        object: input.object,
        width: input.width,
        height: input.height,
        seed: input.seed,
      })
    : buildRemovalTask({
        baseImageUrl: input.baseImageUrl,
        maskUrl: input.maskUrl,
        width: input.width,
        height: input.height,
      })
