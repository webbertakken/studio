import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
/**
 * `yarn studio model convert` and `model download` (docs/specs/015-studio/model-conversion.md,
 * "The CLI").
 */
import { sha256Hex } from '../../src/shared/kernel'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { MODEL_WAIT_POLL_MS, modelCommands } from './model'

const REVISION = 'f978d83cfc41fa3c76435a4c96417e055220c735'
const SOURCE = `hf:zarqankhn/quickdraw-345-tflite@${REVISION}`
const MODEL_BYTES = new Uint8Array([0x08, 0x07, 0x12, 0x07, 0x74, 0x66])
const JOB_ID = '6f1c2d3e-0000-4000-8000-000000000001'
const ASSET_PATH = `/api/v1/generation/assets/doodleGames/model_convert/${JOB_ID}/latest.onnx`

const scores = (top1: number, top5: number) => ({ top1, top5 })

const reportFor = async (bytes: Uint8Array<ArrayBuffer>) => ({
  kind: 'model_convert',
  sha256: await sha256Hex(bytes),
  bytes: bytes.byteLength,
  source: SOURCE,
  file: 'quickdraw_model_int8.tflite',
  converter: { name: 'tf2onnx', version: '1.16.1', opset: 13 },
  runtime: { name: 'onnxruntime', version: '1.20.1' },
  input: { name: 'input', shape: [1, 28, 28, 1], type: 'float32' },
  output: { name: 'output', shape: [1, 345], type: 'float32' },
  labels: ['cat'],
  labelsMatchCategories: true,
  gate: {
    dataset: 'quickdraw-raw',
    seed: 3577,
    drawingsPerWord: 100,
    drawings: 34500,
    recognised: 31000,
    recipe: 'quickdraw-issue-19',
    accuracy: {
      inkOnDark: {
        onnx: scores(0.7612, 0.9218),
        source: scores(0.7615, 0.922),
        onnxRecognised: scores(0.8, 0.95),
      },
      darkOnLight: {
        onnx: scores(0.1, 0.2),
        source: scores(0.1, 0.2),
        onnxRecognised: scores(0.1, 0.2),
      },
    },
  },
  references: [{ label: 'cat', keyId: '5', strokes: [], raster: 'AAAA' }],
  durationsMs: { fetch: 1, convert: 2, gate: 3 },
})

type Conversion = {
  status: string
  lastError?: string | null
  report?: unknown
  assetPath?: string | null
}

/** A studio whose conversion reads as each of `conversions` in turn, the last one for good. */
const studio = (conversions: ReadonlyArray<Conversion>, file: Uint8Array = MODEL_BYTES) => {
  const posts: Array<{ path: string; body: unknown }> = []
  const reads: string[] = []
  let index = 0
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    if (init?.method === 'POST') {
      posts.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
      return new Response(
        JSON.stringify({
          conversion: {
            id: JOB_ID,
            gameId: 'doodleGames',
            assetName: `doodleGames/model_convert/${JOB_ID}`,
          },
        }),
        { status: 201 },
      )
    }
    reads.push(path)
    if (path === ASSET_PATH) return new Response(new Uint8Array(file))
    const current = conversions[Math.min(index, conversions.length - 1)]
    index += 1
    return new Response(
      JSON.stringify({
        conversion: {
          id: JOB_ID,
          gameId: 'doodleGames',
          attempts: 0,
          completedAt: null,
          lastError: null,
          assetPath: null,
          report: null,
          ...current,
        },
      }),
    )
  }
  return { posts, reads, fetchImpl }
}

const run = async (argv: ReadonlyArray<string>, fetchImpl: typeof fetch) => {
  const args = parseArgs(argv)
  const found = findCommand(modelCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  const said: string[] = []
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: (line) => said.push(line),
    openBrowser: async () => false,
  }
  return { ...(await found.command.run(context)), said }
}

const CONVERT = [
  'model',
  'convert',
  'doodleGames',
  '--source',
  SOURCE,
  '--file',
  'quickdraw_model_int8.tflite',
]

afterEach(() => {
  vi.useRealTimers()
})

describe('model convert', () => {
  it('queues the spec task with its defaults and prints the job id', async () => {
    const { posts, fetchImpl } = studio([{ status: 'queued' }])

    const { lines } = await run(CONVERT, fetchImpl)

    expect(posts).toEqual([
      {
        path: '/api/v1/generation/model-conversions',
        body: {
          projectId: 'doodleGames',
          task: {
            kind: 'model_convert',
            source: SOURCE,
            file: 'quickdraw_model_int8.tflite',
            converter: 'tf2onnx',
            opset: 13,
            gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 100, seed: 3577 },
            recipe: 'quickdraw-issue-19',
            polarities: ['inkOnDark', 'darkOnLight'],
            referenceCount: 20,
          },
        },
      },
    ])
    expect(lines[0]).toBe(`${JOB_ID}  queued  doodleGames`)
  })

  it('passes --labels, --opset, --seed, --per-word and --references', async () => {
    const { posts, fetchImpl } = studio([{ status: 'queued' }])

    await run(
      [
        ...CONVERT,
        '--labels',
        'labels.txt',
        '--opset',
        '15',
        '--seed',
        '7',
        '--per-word',
        '10',
        '--references',
        '0',
      ],
      fetchImpl,
    )

    expect(posts[0]?.body).toMatchObject({
      task: {
        labels: 'labels.txt',
        opset: 15,
        gateSet: { drawingsPerWord: 10, seed: 7 },
        referenceCount: 0,
      },
    })
  })

  it.each([
    ['a branch for a revision', ['--source', 'hf:zarqankhn/quickdraw-345-tflite@main'], 'source'],
    ['a fractional opset', ['--opset', '13.5'], 'opset'],
    ['a per-word count past the cap', ['--per-word', '1001'], 'gateSet.drawingsPerWord'],
    ['a word for a seed', ['--seed', 'many'], 'gateSet.seed'],
  ])('refuses %s before sending anything', async (_name, flags, field) => {
    const { posts, fetchImpl } = studio([{ status: 'queued' }])

    await expect(run([...CONVERT, ...flags], fetchImpl)).rejects.toThrow(field)
    expect(posts).toEqual([])
  })

  it.each([
    [
      'the project',
      ['model', 'convert', '--source', SOURCE, '--file', 'm.tflite'],
      'Missing project id',
    ],
    ['the source', ['model', 'convert', 'doodleGames', '--file', 'm.tflite'], '--source'],
    ['the file', ['model', 'convert', 'doodleGames', '--source', SOURCE], '--file'],
  ])('refuses without %s', async (_name, argv, message) => {
    const { posts, fetchImpl } = studio([{ status: 'queued' }])
    await expect(run(argv, fetchImpl)).rejects.toThrow(message)
    expect(posts).toEqual([])
  })

  it('with --wait, waits through queued and claimed and prints the gate table', async () => {
    vi.useFakeTimers()
    const report = await reportFor(MODEL_BYTES)
    const { fetchImpl } = studio([
      { status: 'queued' },
      { status: 'claimed' },
      { status: 'done', report, assetPath: ASSET_PATH },
    ])

    const running = run([...CONVERT, '--wait'], fetchImpl)
    await vi.advanceTimersByTimeAsync(MODEL_WAIT_POLL_MS * 2)
    const { lines, said } = await running

    expect(said).toEqual(['  waiting: queued', '  waiting: claimed'])
    expect(lines).toEqual([
      `${JOB_ID}  done  doodleGames`,
      `sha256 ${report.sha256}  ${MODEL_BYTES.byteLength} bytes  tf2onnx 1.16.1 opset 13`,
      'gate quickdraw-raw  seed 3577  100 a word  34500 drawings  31000 recognised',
      'polarity     onnx top1  top5    source top1  top5    recognised top1  top5',
      'inkOnDark    0.7612     0.9218  0.7615       0.9220  0.8000           0.9500',
      'darkOnLight  0.1000     0.2000  0.1000       0.2000  0.1000           0.2000',
      `download: yarn studio model download doodleGames ${JOB_ID} --out <dir> --prefix <prefix>`,
    ])
  })

  it('with --wait, names the failed step', async () => {
    const { fetchImpl } = studio([{ status: 'failed', lastError: 'convert: tf2onnx exited 1' }])

    await expect(run([...CONVERT, '--wait'], fetchImpl)).rejects.toThrow(
      `Conversion ${JOB_ID} failed: convert: tf2onnx exited 1`,
    )
  })

  it('with --wait <seconds>, stops waiting after them and says how to pick it up', async () => {
    vi.useFakeTimers()
    const { fetchImpl } = studio([{ status: 'claimed' }])

    const running = run([...CONVERT, '--wait', '30'], fetchImpl)
    const failure = running.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await failure).toMatchObject({ message: `Conversion ${JOB_ID} is not done after 30s` })
  })

  it('refuses a --wait that is no number of seconds', async () => {
    const { posts, fetchImpl } = studio([{ status: 'queued' }])
    await expect(run([...CONVERT, '--wait', 'soon'], fetchImpl)).rejects.toThrow(
      '--wait soon is no number of seconds',
    )
    expect(posts).toEqual([])
  })
})

describe('model download', () => {
  const DOWNLOAD = ['model', 'download', 'doodleGames', JOB_ID]

  it('writes <modelVersion>.onnx and <modelVersion>.report.json after checking the sha256', async () => {
    const out = await mkdtemp(join(tmpdir(), 'model-download-'))
    const report = await reportFor(MODEL_BYTES)
    const { fetchImpl } = studio([{ status: 'done', report, assetPath: ASSET_PATH }])
    const version = `qd345-${report.sha256.slice(0, 16)}`

    const { lines } = await run([...DOWNLOAD, '--out', out, '--prefix', 'qd345'], fetchImpl)

    expect((await readdir(out)).toSorted()).toEqual([`${version}.onnx`, `${version}.report.json`])
    expect(new Uint8Array(await readFile(join(out, `${version}.onnx`)))).toEqual(MODEL_BYTES)
    expect(JSON.parse(await readFile(join(out, `${version}.report.json`), 'utf8'))).toEqual(report)
    expect(lines.slice(0, 3)).toEqual([
      `${version}  ${MODEL_BYTES.byteLength} bytes  sha256 verified`,
      `saved   ${join(out, `${version}.onnx`)}`,
      `saved   ${join(out, `${version}.report.json`)}`,
    ])
  })

  it('writes nothing when the file is not the one the report names', async () => {
    const out = await mkdtemp(join(tmpdir(), 'model-download-'))
    const report = await reportFor(MODEL_BYTES)
    const { fetchImpl } = studio(
      [{ status: 'done', report, assetPath: ASSET_PATH }],
      new Uint8Array([1]),
    )

    await expect(run([...DOWNLOAD, '--out', out, '--prefix', 'qd345'], fetchImpl)).rejects.toThrow(
      `the file's sha256 is not the report's ${report.sha256}`,
    )
    expect(await readdir(out)).toEqual([])
  })

  it('refuses a conversion that is not done, with its status', async () => {
    const { reads, fetchImpl } = studio([{ status: 'claimed' }])

    await expect(
      run([...DOWNLOAD, '--out', '/tmp/x', '--prefix', 'qd345'], fetchImpl),
    ).rejects.toThrow(`Conversion ${JOB_ID} is claimed, not done`)
    expect(reads).not.toContain(ASSET_PATH)
  })

  it('refuses a report that does not read as a conversion report', async () => {
    const { fetchImpl } = studio([
      { status: 'done', report: { kind: 'model_convert' }, assetPath: ASSET_PATH },
    ])

    await expect(
      run([...DOWNLOAD, '--out', '/tmp/x', '--prefix', 'qd345'], fetchImpl),
    ).rejects.toThrow(`Conversion ${JOB_ID} has no readable report`)
  })

  it.each([
    ['--out', ['--prefix', 'qd345'], 'an output folder is needed'],
    ['--prefix', ['--out', '/tmp/x'], 'a model version prefix is needed'],
  ])('refuses without %s before sending anything', async (_name, flags, message) => {
    const { reads, fetchImpl } = studio([{ status: 'done' }])
    await expect(run([...DOWNLOAD, ...flags], fetchImpl)).rejects.toThrow(message)
    expect(reads).toEqual([])
  })

  it('refuses a prefix that is no safe file name', async () => {
    const { reads, fetchImpl } = studio([{ status: 'done' }])
    await expect(
      run([...DOWNLOAD, '--out', '/tmp/x', '--prefix', '../QD'], fetchImpl),
    ).rejects.toThrow('--prefix is lower-case letters, digits and inner hyphens')
    expect(reads).toEqual([])
  })
})
