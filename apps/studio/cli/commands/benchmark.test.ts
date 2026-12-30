import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { harbourBenchmark } from '../../src/shared/listening/judgeBenchmark.fixture'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand } from '../registry'
import { benchmarkCommands } from './benchmark'

const nameOf = (words: string) => `${createHash('sha256').update(words).digest('hex')}.flac`
const TAKES = ['fLaC a knock', 'fLaC a rope', 'fLaC a bell']
const FILES = TAKES.map(nameOf)
let folder: string
let sent: string[]

const run = async (missing: readonly string[] | null, ...operands: string[]) => {
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    sent.push(`${init?.method} ${path.replace('/api/v1/generation/judge-benchmark', '')}`)
    if (missing === null)
      return Response.json({ error: 'Sign in first', code: 'signed_out' }, { status: 401 })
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
  for (const words of TAKES.slice(0, 2))
    await writeFile(join(folder, 'audio', nameOf(words)), words)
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

  describe('as a dry run', () => {
    const third = () => writeFile(join(folder, 'audio', FILES[2] ?? ''), TAKES[2] ?? '')

    it('says what it would send and to whom, and sends nothing', async () => {
      await third()
      const { lines } = await run(FILES.slice(0, 1), folder, '--dry-run')

      expect(sent).toEqual(['POST /takes/missing'])
      expect(lines).toEqual([
        'A push to https://studio.test would send:',
        '  the numbers of 5 judges, which every member reads',
        '  278 cases with their briefs, which the owner alone opens',
        '  3 takes, 0 MB, which the owner alone hears',
        '  1 of the takes are new there, 0 MB',
        'Every take reads and fits its name. Nothing was sent.',
      ])
    })

    it('says so before a sign-in too, but for what is there already', async () => {
      await third()
      const { lines, json } = await run(null, folder, '--dry-run')

      expect(lines.join('\n')).toContain('You are not signed in there')
      expect(json).toMatchObject({ takes: 3, newTakes: null })
    })

    it.each([
      ['is not there', async () => undefined, 'cannot be read'],
      [
        'holds other bytes',
        () => writeFile(join(folder, 'audio', FILES[2] ?? ''), 'fLaC'),
        'other bytes',
      ],
    ])('finds a take that %s before anything is sent', async (_, spoil, message) => {
      await spoil()

      await expect(run([], folder, '--dry-run')).rejects.toThrow(message)
      expect(sent).toEqual([])
    })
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
