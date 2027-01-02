/**
 * Pure helpers for turning a photo set + selected instructions into a worker image-edit job.
 *
 * The studio enqueues an `image` task carrying the base image (`init_image_url`), a mask
 * (`mask_url`, white = the region to change) and a numbered edit brief. The local studio worker
 * runs a mask-guided image-to-image (inpainting) model to realise the changes.
 */

import type { WorkerTaskPayload } from '../../../shared'

/** They edit by an instruction and get the original without a mask, so the shape must name its object. */
const MASK_FREE_REMOVERS: readonly string[] = [
  'flux2-klein-4b-removal',
  'qwen-image-edit',
  'qwen-image-edit-2511',
  'ideogram-4.6-dev',
]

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
  MASK_FREE_REMOVERS.includes(model)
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
