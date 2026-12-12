import { describe, expect, it } from 'vitest'
import type { WorkerTaskKind, WorkerTaskPayload } from '../../../../shared'
import { stringMatching } from '../../../../shared/kernel/testing'
import { isTextOnlyLlmTask } from '../../../../shared/types/languageModels'
import { decodeModelConvertTask } from '../../../../shared/types/modelConversion'
import { decodeSoundTask } from '../../../../shared/types/sound'
import { buildVerificationTask } from './buildVerificationTask'

function parse(kind: WorkerTaskKind, modelId: string): WorkerTaskPayload {
  return JSON.parse(buildVerificationTask(kind, modelId, ORIGIN).taskJson) as WorkerTaskPayload
}

const ORIGIN = 'https://studio.minis.gg'

describe('buildVerificationTask', () => {
  it('builds a tiny image task', () => {
    const built = buildVerificationTask('image', 'flux1-dev', ORIGIN)
    const task = parse('image', 'flux1-dev')
    expect(task).toMatchObject({ kind: 'image', width: 256, height: 256, steps: 2, ext: 'webp' })
    if (task.kind === 'image') expect(task.prompt).toContain('flux1-dev')
    expect(built.ext).toBe('webp')
  })

  it('builds a 4-token vision ping that reads the studio favicon (no text-only llm job)', () => {
    const task = parse('llm', 'vision')
    expect(task).toMatchObject({
      kind: 'llm',
      maxTokens: 4,
      temperature: 0,
      images: ['https://studio.minis.gg/favicon-32.png'],
    })
    expect(isTextOnlyLlmTask(task)).toBe(false)
  })

  it('builds an stt task with a known clip and language', () => {
    const task = parse('audio_stt', 'whisper')
    expect(task.kind).toBe('audio_stt')
    if (task.kind === 'audio_stt') {
      expect(task.inputUrl).toMatch(/^https:\/\//)
      expect(task.language).toBe('en')
    }
  })

  it('builds a tts task', () => {
    const built = buildVerificationTask('audio_tts', 'tts', ORIGIN)
    const task = parse('audio_tts', 'tts')
    expect(task).toMatchObject({ kind: 'audio_tts', text: 'verification' })
    expect(built.ext).toBe('wav')
  })

  it('builds a short video task', () => {
    const task = parse('video', 'svd')
    expect(task).toMatchObject({ kind: 'video', seconds: 0.5, fps: 16 })
  })

  it("turns the studio's 512 px icon into a GLB at the model's own budget", () => {
    const built = buildVerificationTask('mesh', 'pixal3d', ORIGIN)
    expect(parse('mesh', 'pixal3d')).toEqual({
      kind: 'mesh',
      imageUrl: `${ORIGIN}/favicon-512.png`,
      seed: 1,
      ext: 'glb',
    })
    expect(built.ext).toBe('glb')
    // The verify route takes the larger of this and the model's estimate: the model's budget.
    expect(built.vramGbEstimate).toBe(0)
  })

  it("draws the studio's 512 px icon greedily at the model's own budget", () => {
    const built = buildVerificationTask('svg', 'unlimited-svg', ORIGIN)
    expect(parse('svg', 'unlimited-svg')).toEqual({
      kind: 'svg',
      imageUrl: `${ORIGIN}/favicon-512.png`,
      ext: 'svg',
    })
    expect(built.ext).toBe('svg')
    expect(built.vramGbEstimate).toBe(0)
  })

  it('converts the guesser on one drawing a word, on the CPU, as a valid task', () => {
    const built = buildVerificationTask('model_convert', 'tf2onnx', ORIGIN)
    const task = parse('model_convert', 'tf2onnx')
    expect(decodeModelConvertTask(task).ok).toBe(true)
    expect(task).toMatchObject({
      kind: 'model_convert',
      source: stringMatching(/^hf:zarqankhn\/quickdraw-345-tflite@[\da-f]{40}$/),
      gateSet: { drawingsPerWord: 1 },
      referenceCount: 0,
    })
    expect(built).toMatchObject({ ext: 'onnx', vramGbEstimate: 0 })
  })

  it('makes one second of sound as a valid task (models-and-profiles.md, Verification)', () => {
    const built = buildVerificationTask('sound', 'stable-audio-3-small-sfx', ORIGIN)
    const task = parse('sound', 'stable-audio-3-small-sfx')
    expect(decodeSoundTask(task).ok).toBe(true)
    expect(task).toEqual({ kind: 'sound', prompt: 'verification', seconds: 1, seed: 0, ext: 'wav' })
    expect(built).toMatchObject({ ext: 'wav' })
  })

  it('carries a sane vram estimate for every kind', () => {
    for (const kind of ['image', 'llm', 'audio_stt', 'audio_tts', 'video'] as const) {
      expect(buildVerificationTask(kind, 'm', ORIGIN).vramGbEstimate).toBeGreaterThan(0)
    }
  })
})
