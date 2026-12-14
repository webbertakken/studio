import { describe, expect, it } from 'vitest'
import { readTaskJson } from './parseTask'

/** Every kind a worker takes reaches its offer; an absent task is told from one this build cannot read (#52). */
describe('readTaskJson', () => {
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
    expect(readTaskJson(JSON.stringify(task))).toEqual({ ok: true, value: task })
  })

  it.each([null, ''])('reads %o as a missing task', (raw) => {
    expect(readTaskJson(raw)).toEqual({ ok: false, violation: { kind: 'missing' } })
  })

  it.each([
    ['{', 'not JSON'],
    ['{"kind":"hologram"}', 'No union variant matched'],
  ])('reads %o as a task it cannot read, saying why', (raw, reason) => {
    const read = readTaskJson(raw)
    expect(read.ok).toBe(false)
    expect(!read.ok && read.violation.kind === 'unreadable' && read.violation.reason).toContain(
      reason,
    )
  })
})
