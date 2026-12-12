/**
 * The model conversion contract (docs/specs/015-studio/model-conversion.md): the `model_convert`
 * task, the conversion report and the model version a download is named by.
 */
import { describe, expect, it } from 'vitest'
import {
  ConversionReportCheck,
  ModelConversionLimits,
  ModelVersion,
  decodeConversionReport,
  decodeModelConvertTask,
} from './modelConversion'

const REVISION = 'f978d83cfc41fa3c76435a4c96417e055220c735'
const SHA256 = 'ab'.repeat(32)

/** The spec's task, verbatim ("The job"). */
const TASK = {
  kind: 'model_convert',
  source: `hf:zarqankhn/quickdraw-345-tflite@${REVISION}`,
  file: 'quickdraw_model_int8.tflite',
  labels: 'labels.txt',
  converter: 'tf2onnx',
  opset: 13,
  gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
  recipe: 'quickdraw-issue-19',
  polarities: ['inkOnDark', 'darkOnLight'],
  referenceCount: 20,
}

const scores = { top1: 0.7612, top5: 0.9218 }

/** The spec's report, trimmed to one label and one reference ("The result"). */
const REPORT = {
  kind: 'model_convert',
  sha256: SHA256,
  bytes: 4,
  source: TASK.source,
  file: TASK.file,
  converter: { name: 'tf2onnx', version: '1.16.1', opset: 13 },
  runtime: { name: 'onnxruntime', version: '1.20.1' },
  input: { name: 'input', shape: [1, 28, 28, 1], type: 'float32' },
  output: { name: 'output', shape: [1, 345], type: 'float32' },
  labels: ['The Eiffel Tower'],
  labelsMatchCategories: true,
  gate: {
    dataset: 'quickdraw-raw',
    seed: 3577,
    drawingsPerWord: 100,
    drawings: 34500,
    recognised: 31000,
    recipe: 'quickdraw-issue-19',
    accuracy: {
      inkOnDark: { onnx: scores, source: scores, onnxRecognised: scores },
      darkOnLight: { onnx: scores, source: scores, onnxRecognised: scores },
    },
  },
  references: [
    {
      label: 'cat',
      keyId: '5',
      strokes: [
        [
          [0, 4],
          [3, 9],
          [0, 15],
        ],
      ],
      raster: 'AAAA',
    },
  ],
  durationsMs: { fetch: 1, convert: 2, gate: 3 },
}

describe('decodeModelConvertTask', () => {
  it('decodes the spec task', () => {
    expect(decodeModelConvertTask(TASK)).toEqual({ ok: true, value: TASK })
  })

  it('takes a task without labels', () => {
    const { labels: _labels, ...withoutLabels } = TASK
    expect(decodeModelConvertTask(withoutLabels).ok).toBe(true)
  })

  it.each([
    ['a branch for a revision', { source: 'hf:zarqankhn/quickdraw-345-tflite@main' }],
    ['a short revision', { source: 'hf:zarqankhn/quickdraw-345-tflite@f978d83' }],
    ['no hub prefix', { source: `zarqankhn/quickdraw-345-tflite@${REVISION}` }],
    ['no owner', { source: `hf:quickdraw-345-tflite@${REVISION}` }],
    ['a path out of the repository', { file: '../secrets.tflite' }],
    ['an absolute file', { file: '/etc/passwd' }],
    ['an empty file', { file: '' }],
    ['another converter', { converter: 'onnxmltools' }],
    ['a fractional opset', { opset: 13.5 }],
    ['a zero opset', { opset: 0 }],
    ['another dataset', { gateSet: { ...TASK.gateSet, dataset: 'quickdraw-simplified' } }],
    ['no drawings per word', { gateSet: { ...TASK.gateSet, drawingsPerWord: 0 } }],
    [
      'too many drawings per word',
      {
        gateSet: {
          ...TASK.gateSet,
          drawingsPerWord: ModelConversionLimits.maxDrawingsPerWord + 1,
        },
      },
    ],
    ['a negative seed', { gateSet: { ...TASK.gateSet, seed: -1 } }],
    ['a seed past 32 bits', { gateSet: { ...TASK.gateSet, seed: 2 ** 32 } }],
    ['another recipe', { recipe: 'quickdraw-numpy' }],
    ['no polarity', { polarities: [] }],
    ['an unknown polarity', { polarities: ['inkOnLight'] }],
    ['a repeated polarity', { polarities: ['inkOnDark', 'inkOnDark'] }],
    ['a negative reference count', { referenceCount: -1 }],
    ['too many references', { referenceCount: ModelConversionLimits.maxReferenceCount + 1 }],
    ['another kind', { kind: 'image' }],
  ])('refuses %s', (_name, change) => {
    expect(decodeModelConvertTask({ ...TASK, ...change }).ok).toBe(false)
  })

  it('names the refused field', () => {
    const decoded = decodeModelConvertTask({ ...TASK, gateSet: { ...TASK.gateSet, seed: -1 } })
    expect(decoded.ok ? null : decoded.violation.path).toBe('gateSet.seed')
  })
})

describe('decodeConversionReport', () => {
  it('decodes the spec report', () => {
    const decoded = decodeConversionReport(REPORT)
    expect(decoded.ok && decoded.value.gate.accuracy.inkOnDark?.onnx.top1).toBe(0.7612)
  })

  it('reads a report scored on one polarity', () => {
    const { darkOnLight: _darkOnLight, ...inkOnDarkOnly } = REPORT.gate.accuracy
    const report = { ...REPORT, gate: { ...REPORT.gate, accuracy: inkOnDarkOnly } }
    expect(decodeConversionReport(report).ok).toBe(true)
  })

  it.each([
    ['a short sha256', { sha256: 'abc' }],
    ['an upper-case sha256', { sha256: 'AB'.repeat(32) }],
    ['no gate', { gate: undefined }],
    ['no bytes', { bytes: undefined }],
    ['another kind', { kind: 'mesh' }],
  ])('refuses %s', (_name, change) => {
    expect(decodeConversionReport({ ...REPORT, ...change }).ok).toBe(false)
  })
})

describe('ConversionReportCheck', () => {
  it('passes a report that names the uploaded file', () => {
    const report = decodeConversionReport(REPORT)
    if (!report.ok) throw new Error(report.violation.message)
    expect(ConversionReportCheck.against(report.value, { sha256: SHA256, bytes: 4 })).toBeNull()
  })

  it('names a digest that is not the file', () => {
    const report = decodeConversionReport(REPORT)
    if (!report.ok) throw new Error(report.violation.message)
    expect(ConversionReportCheck.against(report.value, { sha256: 'cd'.repeat(32), bytes: 4 })).toBe(
      `the report's sha256 ${SHA256} is not the file's ${'cd'.repeat(32)}`,
    )
  })

  it('names a size that is not the file', () => {
    const report = decodeConversionReport(REPORT)
    if (!report.ok) throw new Error(report.violation.message)
    expect(ConversionReportCheck.against(report.value, { sha256: SHA256, bytes: 5 })).toBe(
      "the report's 4 bytes are not the file's 5",
    )
  })
})

describe('ModelVersion', () => {
  it('is the prefix and the first 16 hex of the sha256', () => {
    expect(ModelVersion.of('qd345', `0123456789abcdef${'0'.repeat(48)}`)).toBe(
      'qd345-0123456789abcdef',
    )
  })

  it.each(['qd345', 'guesser-v2'])('takes the prefix %s', (prefix) => {
    expect(ModelVersion.isPrefix(prefix)).toBe(true)
  })

  it.each(['', 'QD345', '../x', 'a b', '-qd'])('refuses the prefix %o', (prefix) => {
    expect(ModelVersion.isPrefix(prefix)).toBe(false)
  })
})
