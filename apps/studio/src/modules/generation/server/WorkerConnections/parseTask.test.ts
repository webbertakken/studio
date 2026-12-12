import { describe, expect, it } from 'vitest'
import { parseTaskJson } from './parseTask'

/** Every kind a worker takes reaches its offer: a task the decoder misses fails as "missing task". */
describe('parseTaskJson', () => {
  it.each([
    { kind: 'image', prompt: 'a fox' },
    { kind: 'mesh', imageUrl: 'https://studio.test/run/input', seed: 1, ext: 'glb' },
    {
      kind: 'model_convert',
      source: `hf:zarqankhn/quickdraw-345-tflite@${'f'.repeat(40)}`,
      file: 'quickdraw_model_int8.tflite',
      converter: 'tf2onnx',
      opset: 13,
      gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
      recipe: 'quickdraw-issue-19',
      polarities: ['inkOnDark'],
      referenceCount: 20,
    },
    {
      kind: 'sound',
      prompt: 'a diesel engine idling',
      seconds: 5,
      seed: 42,
      loop: true,
      ext: 'wav',
    },
  ])('reads a stored $kind task', (task) => {
    expect(parseTaskJson(JSON.stringify(task))).toEqual(task)
  })

  it.each([null, '', '{', '{"kind":"hologram"}'])('reads %o as no task', (raw) => {
    expect(parseTaskJson(raw)).toBeUndefined()
  })
})
