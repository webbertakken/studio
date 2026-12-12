/**
 * The orchestrator parses the JSON-encoded `modelSource` column off
 * every `StoredJob` before shipping it on an `offer` frame.  Anything
 * malformed has to fall back to `undefined` so the worker just
 * doesn't get a modelSource (and decides accordingly), instead of the
 * DO crashing mid-offer.
 */
import { describe, expect, it } from 'vitest'
import { parseModelSourceJson } from './parseModelSource'

describe('parseModelSourceJson', () => {
  it('returns undefined for null', () => {
    expect(parseModelSourceJson(null)).toBeUndefined()
  })

  it('returns undefined for the empty string', () => {
    expect(parseModelSourceJson('')).toBeUndefined()
  })

  it('returns undefined for malformed JSON', () => {
    expect(parseModelSourceJson('{not json')).toBeUndefined()
  })

  it('returns undefined when shape is wrong (missing engine)', () => {
    expect(parseModelSourceJson(JSON.stringify({ files: [], cliDefaults: {} }))).toBeUndefined()
  })

  it('returns undefined when files is not an array', () => {
    expect(
      parseModelSourceJson(JSON.stringify({ engine: 'sd-cpp', files: 'no', cliDefaults: {} })),
    ).toBeUndefined()
  })

  it('returns the parsed object on a valid payload', () => {
    const valid = {
      engine: 'sd-cpp',
      files: [
        {
          role: 'diffusion-model',
          url: 'https://example.com/m.gguf',
          filename: 'm.gguf',
        },
      ],
      cliDefaults: { cfgScale: 1, steps: 8, width: 512, height: 512 },
    }
    expect(parseModelSourceJson(JSON.stringify(valid))).toEqual(valid)
  })

  it('accepts the torch engine (a mesh model) with no files and its pipeline', () => {
    const pixal3d = {
      engine: 'torch',
      files: [],
      cliDefaults: {
        cfgScale: 7.5,
        steps: 12,
        width: 1024,
        height: 1024,
        pipeline: 'pixal3d',
        maxVramGib: 16.5,
        lowVram: true,
      },
    }
    expect(parseModelSourceJson(JSON.stringify(pixal3d))).toEqual(pixal3d)
  })

  it('accepts the onnx engine (LaMa removal) with a single model file', () => {
    const lama = {
      engine: 'onnx',
      files: [
        {
          role: 'model',
          url: 'https://example.com/lama_fp32.onnx',
          filename: 'lama_fp32.onnx',
        },
      ],
      cliDefaults: { cfgScale: 1, steps: 1, width: 1024, height: 768 },
    }
    expect(parseModelSourceJson(JSON.stringify(lama))).toEqual(lama)
  })

  it('ships FLUX.1’s two encoder roles, and drops a source with a role it does not know', () => {
    const file = (role: string) => ({ role, url: `https://example.com/${role}`, filename: role })
    const flux1 = {
      engine: 'sd-cpp',
      files: [
        file('diffusion-model'),
        file('text-encoder-clip-l'),
        file('text-encoder-t5xxl'),
        file('vae'),
      ],
      cliDefaults: { cfgScale: 1, steps: 4, width: 512, height: 512 },
    }
    expect(parseModelSourceJson(JSON.stringify(flux1))).toEqual(flux1)
    expect(
      parseModelSourceJson(JSON.stringify({ ...flux1, files: [file('text-encoder-umt5')] })),
    ).toBeUndefined()
  })
})
