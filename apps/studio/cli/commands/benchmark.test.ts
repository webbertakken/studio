import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { harbourBenchmark } from '../../src/shared/listening/judgeBenchmark.fixture'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand } from '../registry'
import { benchmarkCommands } from './benchmark'

const FILES = ['a', 'b', 'c'].map((letter) => `${letter.repeat(64)}.flac`)
let folder: string
let sent: string[]

const run = async (missing: readonly string[], ...operands: string[]) => {
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    sent.push(`${init?.method} ${path.replace('/api/v1/generation/judge-benchmark', '')}`)
    if (init?.method === 'POST') return Response.json({ missing })
    return path.includes('/takes/')
      ? Response.json({ file: path.split('/').at(-1) }, { status: 201 })
      : Response.json({ judges: 5, cases: 278 })
  }
  const args = parseArgs(['benchmark', 'push', ...operands])
  const found = findCommand(benchmarkCommands, args.positionals)
  if (found === null) throw new Error('no such command')
  return found.command.run({
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: () => undefined,
    openBrowser: async () => false,
  })
}

beforeEach(async () => {
  sent = []
  folder = await mkdtemp(join(tmpdir(), 'studio-benchmark-'))
  await mkdir(join(folder, 'audio'))
  await writeFile(join(folder, 'results.json'), JSON.stringify(harbourBenchmark({ files: FILES })))
  for (const file of FILES.slice(0, 2)) await writeFile(join(folder, 'audio', file), 'fLaC')
})

describe('yarn studio benchmark push', () => {
  it('brings the takes that are missing, and the benchmark after all of them', async () => {
    const { lines } = await run(FILES.slice(0, 2), folder)

    expect(sent[0]).toBe('POST /takes/missing')
    expect(sent.slice(1, 3).toSorted()).toEqual([
      `PUT /takes/${FILES[0]}`,
      `PUT /takes/${FILES[1]}`,
    ])
    expect(sent.slice(3)).toEqual(['PUT '])
    expect(lines).toEqual([
      '+ 5 judges on 278 cases; 2 of 3 takes were new',
      '  https://studio.test/models/benchmarks',
    ])
  })

  it('changes nothing when a take is not in the folder', async () => {
    await expect(run([FILES[2] ?? ''], folder)).rejects.toMatchObject({ kind: 'usage' })
    expect(sent).toEqual(['POST /takes/missing'])
  })

  it.each([
    ['no folder is named', [], 'Name the folder'],
    ['the folder has no results', ['/nowhere'], 'cannot be read'],
  ])('sends nothing when %s', async (_, operands, message) => {
    await expect(run([], ...operands)).rejects.toThrow(message)
    expect(sent).toEqual([])
  })

  it.each([
    ['no JSON', 'judges: 5', 'is no JSON'],
    ['another shape', '{"version":2}', 'does not read'],
  ])('sends nothing when the results are %s', async (_, text, message) => {
    await writeFile(join(folder, 'results.json'), text)

    await expect(run([], folder)).rejects.toThrow(message)
    expect(sent).toEqual([])
  })
})
