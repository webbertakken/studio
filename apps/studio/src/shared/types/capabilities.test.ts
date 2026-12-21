/**
 * Capability catalogue tests.
 *
 * The model + profile + settings UIs read the runtime registry; the
 * orchestrator + wire-format types read the typed unions.  These
 * tests stop the two from drifting:
 *   - every slug in the typed union appears in the runtime list;
 *   - every runtime list entry appears in the typed union;
 *   - no duplicates;
 *   - guards narrow correctly;
 *   - subset helpers behave.
 */
import { describe, expect, it } from 'vitest'
import {
  ALL_AUDIO_STT_CAPABILITIES,
  ALL_AUDIO_TTS_CAPABILITIES,
  ALL_IMAGE_CAPABILITIES,
  ALL_LLM_CAPABILITIES,
  ALL_MESH_CAPABILITIES,
  ALL_MODEL_CONVERT_CAPABILITIES,
  ALL_SOUND_CAPABILITIES,
  ALL_VIDEO_CAPABILITIES,
  CAPABILITY_REGISTRY,
  audioSttCapabilities,
  audioTtsCapabilities,
  capabilitiesForKind,
  imageCapabilities,
  isAudioSttCapability,
  isAudioTtsCapability,
  isCapabilityFor,
  isImageCapability,
  isLlmCapability,
  isSubset,
  isMeshCapability,
  isSvgCapability,
  isModelConvertCapability,
  isSoundCapability,
  isVideoCapability,
  llmCapabilities,
  missingFrom,
  meshCapabilities,
  svgCapabilities,
  ALL_SVG_CAPABILITIES,
  videoCapabilities,
  type AudioSttCapability,
  type AudioTtsCapability,
  type ImageCapability,
  type LlmCapability,
  type VideoCapability,
} from './capabilities'
import { WORKER_TASK_KINDS, type WorkerTaskKind } from './worker'

const KINDS: readonly WorkerTaskKind[] = WORKER_TASK_KINDS

describe('CAPABILITY_REGISTRY', () => {
  it('exposes the same lists as the per-kind arrays', () => {
    expect(CAPABILITY_REGISTRY.image).toBe(ALL_IMAGE_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.llm).toBe(ALL_LLM_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.audio_stt).toBe(ALL_AUDIO_STT_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.audio_tts).toBe(ALL_AUDIO_TTS_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.video).toBe(ALL_VIDEO_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.mesh).toBe(ALL_MESH_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.svg).toBe(ALL_SVG_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.model_convert).toBe(ALL_MODEL_CONVERT_CAPABILITIES)
    expect(CAPABILITY_REGISTRY.sound).toBe(ALL_SOUND_CAPABILITIES)
  })

  it('sound takes its words, length, seed, loop and format (models-and-profiles.md, Sound model)', () => {
    expect(ALL_SOUND_CAPABILITIES).toEqual(['prompt', 'seconds', 'seed', 'loop', 'ext'])
    expect(isCapabilityFor('sound', 'loop')).toBe(true)
    expect(isCapabilityFor('sound', 'negativePrompt')).toBe(false)
    expect(isSoundCapability('seconds')).toBe(true)
  })

  it('model_convert takes its source, converter, gate set and references', () => {
    expect(ALL_MODEL_CONVERT_CAPABILITIES).toEqual(['source', 'opset', 'gateSet', 'references'])
    expect(isCapabilityFor('model_convert', 'gateSet')).toBe(true)
    expect(isCapabilityFor('model_convert', 'prompt')).toBe(false)
    expect(isModelConvertCapability('source')).toBe(true)
  })

  it("mesh takes the picture, the seed and a chain's options", () => {
    expect(ALL_MESH_CAPABILITIES).toEqual(['image', 'seed', 'options'])
    expect(meshCapabilities()).toBe(ALL_MESH_CAPABILITIES)
    expect(isCapabilityFor('mesh', 'image')).toBe(true)
    expect(isCapabilityFor('mesh', 'prompt')).toBe(false)
    expect(isMeshCapability('seed')).toBe(true)
  })

  it('svg takes the picture and the temperature', () => {
    expect(ALL_SVG_CAPABILITIES).toEqual(['image', 'temperature'])
    expect(svgCapabilities()).toBe(ALL_SVG_CAPABILITIES)
    expect(isCapabilityFor('svg', 'temperature')).toBe(true)
    expect(isCapabilityFor('svg', 'seed')).toBe(false)
    expect(isSvgCapability('image')).toBe(true)
  })

  it.each(KINDS)('has no duplicate slugs for kind %s', (kind) => {
    const list = CAPABILITY_REGISTRY[kind]
    expect(new Set(list).size).toBe(list.length)
  })

  it.each(KINDS)('returns a non-empty list for kind %s', (kind) => {
    expect(CAPABILITY_REGISTRY[kind].length).toBeGreaterThan(0)
  })
})

describe('per-kind contents', () => {
  it('image lists the wire-aligned fields in display order', () => {
    expect(ALL_IMAGE_CAPABILITIES).toEqual([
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
    ])
  })

  it('llm covers chat-completion-style fields', () => {
    expect(ALL_LLM_CAPABILITIES).toEqual([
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
    ])
  })

  it('audio_stt covers whisper-style fields', () => {
    expect(ALL_AUDIO_STT_CAPABILITIES).toEqual([
      'inputUrl',
      'language',
      'translate',
      'prompt',
      'vad',
      'timestamps',
    ])
  })

  it('audio_tts covers piper-style fields', () => {
    expect(ALL_AUDIO_TTS_CAPABILITIES).toEqual(['text', 'voice', 'speed', 'language', 'ext'])
  })

  it('video mirrors image fields plus duration / fps', () => {
    expect(ALL_VIDEO_CAPABILITIES).toEqual([
      'prompt',
      'negativePrompt',
      'initImage',
      'seconds',
      'fps',
      'widthHeight',
      'ext',
    ])
  })
})

describe('lookup helpers', () => {
  it('returns the same array each kind exposes', () => {
    expect(imageCapabilities()).toBe(ALL_IMAGE_CAPABILITIES)
    expect(llmCapabilities()).toBe(ALL_LLM_CAPABILITIES)
    expect(audioSttCapabilities()).toBe(ALL_AUDIO_STT_CAPABILITIES)
    expect(audioTtsCapabilities()).toBe(ALL_AUDIO_TTS_CAPABILITIES)
    expect(videoCapabilities()).toBe(ALL_VIDEO_CAPABILITIES)
  })

  it.each(KINDS)('capabilitiesForKind returns the registry entry for %s', (kind) => {
    expect(capabilitiesForKind(kind)).toBe(CAPABILITY_REGISTRY[kind])
  })
})

describe('type guards', () => {
  it('isImageCapability accepts every image slug', () => {
    for (const slug of ALL_IMAGE_CAPABILITIES) {
      expect(isImageCapability(slug)).toBe(true)
    }
  })

  it('isImageCapability rejects slugs from other kinds + non-strings', () => {
    expect(isImageCapability('messages')).toBe(false)
    expect(isImageCapability('inputUrl')).toBe(false)
    expect(isImageCapability('text')).toBe(false)
    expect(isImageCapability('')).toBe(false)
    expect(isImageCapability(undefined)).toBe(false)
    expect(isImageCapability(123)).toBe(false)
  })

  it('isLlmCapability accepts every llm slug', () => {
    for (const slug of ALL_LLM_CAPABILITIES) {
      expect(isLlmCapability(slug)).toBe(true)
    }
    expect(isLlmCapability('negativePrompt')).toBe(false)
    expect(isLlmCapability('initImage')).toBe(false)
  })

  it('isAudioSttCapability accepts every stt slug', () => {
    for (const slug of ALL_AUDIO_STT_CAPABILITIES) {
      expect(isAudioSttCapability(slug)).toBe(true)
    }
    expect(isAudioSttCapability('text')).toBe(false)
  })

  it('isAudioTtsCapability accepts every tts slug', () => {
    for (const slug of ALL_AUDIO_TTS_CAPABILITIES) {
      expect(isAudioTtsCapability(slug)).toBe(true)
    }
    expect(isAudioTtsCapability('inputUrl')).toBe(false)
  })

  it('isVideoCapability accepts every video slug', () => {
    for (const slug of ALL_VIDEO_CAPABILITIES) {
      expect(isVideoCapability(slug)).toBe(true)
    }
    expect(isVideoCapability('voice')).toBe(false)
  })

  it.each(KINDS)('isCapabilityFor narrows correctly for kind %s', (kind) => {
    const slugs: readonly string[] = CAPABILITY_REGISTRY[kind]
    for (const slug of slugs) {
      expect(isCapabilityFor(kind, slug)).toBe(true)
    }
    expect(isCapabilityFor(kind, 'definitelyNotAReal__Slug')).toBe(false)
    expect(isCapabilityFor(kind, '')).toBe(false)
    expect(isCapabilityFor(kind, 42)).toBe(false)
  })
})

describe('type-level coverage', () => {
  it('image union members are listed', () => {
    const samples: ImageCapability[] = [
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
    ]
    for (const slug of samples) {
      expect(ALL_IMAGE_CAPABILITIES).toContain(slug)
    }
  })

  it('llm union members are listed', () => {
    const samples: LlmCapability[] = [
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
    ]
    for (const slug of samples) {
      expect(ALL_LLM_CAPABILITIES).toContain(slug)
    }
  })

  it('stt union members are listed', () => {
    const samples: AudioSttCapability[] = [
      'inputUrl',
      'language',
      'translate',
      'prompt',
      'vad',
      'timestamps',
    ]
    for (const slug of samples) {
      expect(ALL_AUDIO_STT_CAPABILITIES).toContain(slug)
    }
  })

  it('tts union members are listed', () => {
    const samples: AudioTtsCapability[] = ['text', 'voice', 'speed', 'language', 'ext']
    for (const slug of samples) {
      expect(ALL_AUDIO_TTS_CAPABILITIES).toContain(slug)
    }
  })

  it('video union members are listed', () => {
    const samples: VideoCapability[] = [
      'prompt',
      'negativePrompt',
      'initImage',
      'seconds',
      'fps',
      'widthHeight',
      'ext',
    ]
    for (const slug of samples) {
      expect(ALL_VIDEO_CAPABILITIES).toContain(slug)
    }
  })
})

describe('subset helpers', () => {
  it('isSubset is true when every slug appears in the superset', () => {
    expect(isSubset(['prompt'], ['prompt', 'ext'])).toBe(true)
    expect(isSubset([], ['prompt'])).toBe(true)
    expect(isSubset(['prompt', 'ext'], ['prompt', 'ext'])).toBe(true)
  })

  it('isSubset is false when a slug is missing', () => {
    expect(isSubset(['initImage'], ['prompt', 'ext'])).toBe(false)
    expect(isSubset(['prompt', 'initImage'], ['prompt'])).toBe(false)
  })

  it('missingFrom returns only the slugs not present in the superset', () => {
    expect(missingFrom(['prompt', 'initImage'], ['prompt'])).toEqual(['initImage'])
    expect(missingFrom(['prompt'], ['prompt'])).toEqual([])
    expect(missingFrom(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c'])
  })
})
