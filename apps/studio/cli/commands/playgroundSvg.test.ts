import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Kernel from '../../src/shared/kernel'
import type { PlaygroundSvg } from '../../src/shared/types/playground'
import { parseArgs } from '../args'
import { StudioClient, StudioError, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { playgroundSvgCommands } from './playgroundSvg'

vi.mock('../../src/shared/kernel', async (importOriginal) => ({
  ...(await importOriginal<typeof Kernel>()),
  sleep: async () => undefined,
}))

const PENDING: PlaygroundSvg = {
  id: 'svg-1',
  modelId: 'unlimited-svg',
  temperature: 0,
  status: 'pending',
  error: null,
  drawingPath: null,
  startedAt: null,
  createdAt: '2026-12-06T12:00:00.000Z',
  settledAt: null,
}
const DONE: PlaygroundSvg = {
  ...PENDING,
  status: 'done',
  drawingPath: '/api/v1/playground/svgs/svg-1/drawing',
  settledAt: '2026-12-06T12:01:00.000Z',
}
const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect/></svg>'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

let reads: ReadonlyArray<PlaygroundSvg | 'blip'>
let posted: FormData[]
let said: string[]
let directory: string

/** A studio whose run reads, in turn, as `reads` (the last one repeats). */
const fetchImpl: typeof fetch = async (url, init) => {
  const path = new URL(url instanceof Request ? url.url : url).pathname
  if (init?.method === 'POST') {
    posted.push(init.body as FormData)
    return Response.json({ svg: PENDING }, { status: 201 })
  }
  if (path.endsWith('/drawing')) return new Response(DRAWING)
  if (path === '/api/v1/playground/svgs') return Response.json({ svgs: [DONE, PENDING] })
  const [next, ...rest] = reads
  if (rest.length > 0) reads = rest
  if (next === 'blip') throw new TypeError('fetch failed')
  return Response.json({ svg: next })
}

const run = async (argv: ReadonlyArray<string>) => {
  const args = parseArgs(argv)
  const found = findCommand(playgroundSvgCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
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
  return found.command.run(context)
}

const picture = async () => {
  const path = join(directory, 'logo.png')
  await import('node:fs/promises').then(({ writeFile }) => writeFile(path, PNG))
  return path
}

beforeEach(async () => {
  reads = [DONE]
  posted = []
  said = []
  directory = await mkdtemp(join(tmpdir(), 'studio-svg-'))
})

describe('playground svg make (agent-access.md, Commands)', () => {
  it('queues a run with the picture, model and temperature, and prints its id', async () => {
    const result = await run([
      'playground',
      'svg',
      'make',
      await picture(),
      '--model',
      'unlimited-svg',
      '--temperature',
      '0.6',
    ])
    const [form] = posted
    expect(form?.get('modelId')).toBe('unlimited-svg')
    expect(form?.get('temperature')).toBe('0.6')
    expect(form?.get('file')).toBeInstanceOf(File)
    expect(result.lines).toEqual(['svg-1  pending  unlimited-svg  t=0'])
  })

  it('waits through a blip and saves the drawing with --out', async () => {
    reads = [PENDING, 'blip', DONE]
    const out = join(directory, 'logo.svg')
    const result = await run(['playground', 'svg', 'make', await picture(), '--out', out])
    expect(await readFile(out, 'utf8')).toBe(DRAWING)
    expect(result.lines).toEqual(['svg-1  done  unlimited-svg  t=0', `saved   ${out}`])
    expect(said.some((line) => line.includes('could not be read'))).toBe(true)
  })

  it("fails with the worker's reason", async () => {
    reads = [{ ...PENDING, status: 'failed', error: 'no SVG in the output' }]
    await expect(run(['playground', 'svg', 'make', await picture(), '--wait'])).rejects.toThrow(
      'SVG run svg-1 failed: no SVG in the output',
    )
  })

  it('refuses a temperature outside 0 to 1 before sending anything', async () => {
    const error = await run([
      'playground',
      'svg',
      'make',
      await picture(),
      '--temperature',
      '1.5',
    ]).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(StudioError)
    expect((error as StudioError).kind).toBe('usage')
    expect(posted).toEqual([])
  })

  it('refuses a picture it cannot read', async () => {
    const error = await run(['playground', 'svg', 'make', join(directory, 'missing.png')]).catch(
      (caught: unknown) => caught,
    )
    expect((error as StudioError).kind).toBe('usage')
  })
})

describe('playground svg get', () => {
  it('saves a finished drawing', async () => {
    const out = join(directory, 'got.svg')
    await run(['playground', 'svg', 'get', 'svg-1', '--out', out])
    expect(await readFile(out, 'utf8')).toBe(DRAWING)
  })

  it('refuses a run that is not done', async () => {
    reads = [PENDING]
    const error = await run([
      'playground',
      'svg',
      'get',
      'svg-1',
      '--out',
      join(directory, 'x.svg'),
    ]).catch((caught: unknown) => caught)
    expect((error as StudioError).kind).toBe('conflict')
  })
})

describe('playground svg list', () => {
  it('prints a line per run, newest first', async () => {
    const result = await run(['playground', 'svg', 'list'])
    expect(result.lines).toEqual([
      'svg-1  done  unlimited-svg  t=0',
      'svg-1  pending  unlimited-svg  t=0',
    ])
  })
})
