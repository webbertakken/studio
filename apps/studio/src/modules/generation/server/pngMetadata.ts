/**
 * Extract metadata from PNG tEXt/iTXt chunks and parse ComfyUI workflow
 * to get generation parameters (model, clip, vae, sampler, etc.).
 */
import { Codec, isPlainObject, type Decoder } from '../../../shared/kernel'

/** Extracted generation parameters from a ComfyUI workflow */
type GenerationMeta = {
  model?: string
  clip?: string
  vae?: string
  sampler?: string
  steps?: number
  cfg?: number
  denoise?: number
  seed?: number
  loras: { name: string; strength: number }[]
}

/**
 * Read PNG tEXt chunks from a raw ArrayBuffer.
 * Returns a map of keyword → text value.
 */
function readPngTextChunks(buffer: ArrayBuffer): Map<string, string> {
  const view = new DataView(buffer)
  const chunks = new Map<string, string>()

  // PNG signature is 8 bytes
  if (buffer.byteLength < 8) return chunks

  let offset = 8 // skip PNG signature

  while (offset + 8 < buffer.byteLength) {
    const length = view.getUint32(offset)
    const typeBytes = new Uint8Array(buffer, offset + 4, 4)
    const type = String.fromCharCode(...typeBytes)

    if (type === 'tEXt') {
      // tEXt chunk: keyword\0text
      const data = new Uint8Array(buffer, offset + 8, length)
      const nullIndex = data.indexOf(0)
      if (nullIndex > 0) {
        const keyword = new TextDecoder().decode(data.subarray(0, nullIndex))
        const text = new TextDecoder().decode(data.subarray(nullIndex + 1))
        chunks.set(keyword, text)
      }
    } else if (type === 'iTXt') {
      // iTXt chunk: keyword\0compressionFlag\0compressionMethod\0languageTag\0translatedKeyword\0text
      const data = new Uint8Array(buffer, offset + 8, length)
      const nullIndex = data.indexOf(0)
      if (nullIndex > 0) {
        const keyword = new TextDecoder().decode(data.subarray(0, nullIndex))
        // Skip compression flag, method, language tag, translated keyword (4 null-separated fields)
        let textStart = nullIndex + 1
        for (let nulls = 0; nulls < 4 && textStart < data.length; textStart++) {
          if (data[textStart] === 0) nulls++
        }
        const text = new TextDecoder().decode(data.subarray(textStart))
        chunks.set(keyword, text)
      }
    } else if (type === 'IEND') {
      break
    }

    // Move to next chunk: length(4) + type(4) + data(length) + crc(4)
    offset += 12 + length
  }

  return chunks
}

type ComfyNode = {
  inputs: Record<string, unknown>
  class_type: string
}

const COMFY_NODE: Decoder<ComfyNode> = Codec.object({
  inputs: Codec.record(Codec.unknown),
  class_type: Codec.string,
})

/** The workflow's nodes by id; an entry that is no node is left out. */
const comfyNodes = (workflow: unknown): Record<string, ComfyNode> =>
  Object.fromEntries(
    Object.entries(isPlainObject(workflow) ? workflow : {}).flatMap(([id, node]) => {
      const decoded = COMFY_NODE(node)
      return decoded.ok ? [[id, decoded.value] as const] : []
    }),
  )

/** A node input as text; the workflow is whatever the PNG carried, so anything else reads as none. */
const textInput = (node: ComfyNode, key: string): string | undefined => {
  const value = node.inputs[key]
  return typeof value === 'string' ? value : undefined
}

const numberInput = (node: ComfyNode, key: string): number | undefined => {
  const value = node.inputs[key]
  return typeof value === 'number' ? value : undefined
}

/** Known model loader class types in ComfyUI */
const MODEL_LOADERS = [
  'UnetLoaderGGUF',
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'UNETLoader',
] as const

/** Known CLIP loader class types */
const CLIP_LOADERS = ['CLIPLoaderGGUF', 'CLIPLoader', 'DualCLIPLoader'] as const

/** Known VAE loader class types */
const VAE_LOADERS = ['VAELoader'] as const

/** Known sampler class types */
const SAMPLERS = ['KSampler', 'KSamplerAdvanced', 'SamplerCustom'] as const

/** Known LoRA loader class types */
const LORA_LOADERS = ['LoraLoaderModelOnly', 'LoraLoader'] as const

function findNodeByClass(
  nodes: Record<string, ComfyNode>,
  classTypes: readonly string[],
): ComfyNode | undefined {
  return Object.values(nodes).find((n) => classTypes.includes(n.class_type))
}

function findAllNodesByClass(
  nodes: Record<string, ComfyNode>,
  classTypes: readonly string[],
): ComfyNode[] {
  return Object.values(nodes).filter((n) => classTypes.includes(n.class_type))
}

/** The sampler node's name, steps, CFG, denoise and seed, whichever it sets. */
function readSamplerSettings(samplerNode: ComfyNode, meta: GenerationMeta): void {
  const inputs = samplerNode.inputs
  const sampler = textInput(samplerNode, 'sampler_name')
  if (sampler) meta.sampler = sampler
  if (typeof inputs.steps === 'number') meta.steps = inputs.steps
  if (typeof inputs.cfg === 'number') meta.cfg = inputs.cfg
  if (typeof inputs.denoise === 'number') meta.denoise = inputs.denoise
  if (typeof inputs.seed === 'number') meta.seed = inputs.seed
}

/** Parse a ComfyUI workflow JSON to extract generation parameters */
function parseComfyWorkflow(workflowJson: string): GenerationMeta | null {
  try {
    const nodes = comfyNodes(JSON.parse(workflowJson))

    const meta: GenerationMeta = { loras: [] }

    // Model
    const modelNode = findNodeByClass(nodes, MODEL_LOADERS)
    if (modelNode) {
      const name = textInput(modelNode, 'unet_name') ?? textInput(modelNode, 'ckpt_name')
      if (name) meta.model = name
    }

    // CLIP
    const clipNode = findNodeByClass(nodes, CLIP_LOADERS)
    if (clipNode) {
      const name = textInput(clipNode, 'clip_name') ?? textInput(clipNode, 'clip_name1')
      if (name) meta.clip = name
    }

    // VAE
    const vaeNode = findNodeByClass(nodes, VAE_LOADERS)
    if (vaeNode) {
      const name = textInput(vaeNode, 'vae_name')
      if (name) meta.vae = name
    }

    // Sampler
    const samplerNode = findNodeByClass(nodes, SAMPLERS)
    if (samplerNode) readSamplerSettings(samplerNode, meta)

    // LoRAs
    const loraNodes = findAllNodesByClass(nodes, LORA_LOADERS)
    for (const node of loraNodes) {
      const name = textInput(node, 'lora_name')
      const strength = numberInput(node, 'strength_model') ?? 0
      if (name && name !== 'none.safetensors' && strength > 0) {
        meta.loras.push({ name, strength })
      }
    }

    return meta
  } catch {
    return null
  }
}

/**
 * Extract generation metadata from a PNG image buffer.
 * Supports ComfyUI (Prompt tEXt chunk with workflow JSON) and
 * A1111/Forge (parameters tEXt chunk with text format).
 */
export function extractGenerationMeta(imageBuffer: ArrayBuffer): GenerationMeta | null {
  const chunks = readPngTextChunks(imageBuffer)

  // ComfyUI: full workflow JSON in "prompt" chunk
  const comfyPrompt = chunks.get('prompt')
  if (comfyPrompt) {
    return parseComfyWorkflow(comfyPrompt)
  }

  // A1111/Forge: "parameters" chunk with text format
  const parameters = chunks.get('parameters')
  if (parameters) {
    return parseA1111Parameters(parameters)
  }

  return null
}

/** Parse A1111/Forge parameters text format */
function parseA1111Parameters(text: string): GenerationMeta | null {
  const meta: GenerationMeta = { loras: [] }

  const modelMatch = /Model:\s*([^\s,]+)/.exec(text)
  if (modelMatch?.[1]) meta.model = modelMatch[1]

  const samplerMatch = /Sampler:\s*([^\s,]+)/.exec(text)
  if (samplerMatch?.[1]) meta.sampler = samplerMatch[1]

  const stepsMatch = /Steps:\s*(\d+)/.exec(text)
  if (stepsMatch?.[1]) meta.steps = Number.parseInt(stepsMatch[1])

  const configMatch = /CFG scale:\s*([\d.]+)/.exec(text)
  if (configMatch?.[1]) meta.cfg = Number.parseFloat(configMatch[1])

  const denoiseMatch = /Denoising strength:\s*([\d.]+)/.exec(text)
  if (denoiseMatch?.[1]) meta.denoise = Number.parseFloat(denoiseMatch[1])

  const seedMatch = /Seed:\s*(\d+)/.exec(text)
  if (seedMatch?.[1]) meta.seed = Number.parseInt(seedMatch[1])

  const vaeMatch = /VAE:\s*([^\s,]+)/.exec(text)
  if (vaeMatch?.[1]) meta.vae = vaeMatch[1]

  // Extract LoRA references: <lora:name:strength>
  const loraRegex = /<lora:([^:>]+):([\d.]+)>/g
  let loraMatch
  while ((loraMatch = loraRegex.exec(text)) !== null) {
    const [, loraName, loraStrength] = loraMatch
    if (loraName === undefined || loraStrength === undefined) continue
    meta.loras.push({ name: loraName, strength: Number.parseFloat(loraStrength) })
  }

  return meta
}
