import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { harbourBenchmark } from '../../src/shared/listening/judgeBenchmark.fixture'
import type { Comparison } from '../../src/shared/pictureBenchmark/pictureBenchmark'
import {
  harbourModel,
  harbourPictures,
} from '../../src/shared/pictureBenchmark/pictureBenchmark.fixture'
import { standingOf } from '../../src/shared/pictureBenchmark/standing'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand } from '../registry'
import { benchmarkCommands } from './benchmark'

const nameOf = (words: string) => `${createHash('sha256').update(words).digest('hex')}.flac`
const TAKES = ['fLaC a knock', 'fLaC a rope', 'fLaC a bell']
const FILES = TAKES.map(nameOf)
let folder: string
let sent: string[]

const runCommand = (words: readonly string[], fetchImpl: typeof fetch) => {
  const args = parseArgs([...words])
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

const run = async (missing: readonly string[] | null, ...operands: string[]) => {
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    sent.push(`${init?.method} ${path.replace(/^.*(?:judge|picture)-benchmark/, '')}`)
    if (missing === null)
      return Response.json({ error: 'Sign in first', code: 'signed_out' }, { status: 401 })
    if (init?.method === 'POST') return Response.json({ missing })
    return /\/(?:takes|pictures)\//.test(path)
      ? Response.json({ file: path.split('/').at(-1) }, { status: 201 })
      : Response.json({ judges: 5, cases: 278 })
  }
  return runCommand(['benchmark', 'push', ...operands], fetchImpl)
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
      '  https://studio.test/benchmarks',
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
      expect(json).toMatchObject({ files: 3, newFiles: null })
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

  describe('of picture models', () => {
    const SCENES = ['the quay', 'without a gull', 'laid in', 'matched']
    const names = SCENES.map((words) => nameOf(words).replace('.flac', '.webp'))
    const [original = '', raw = '', composite = '', matched = ''] = names

    beforeEach(async () => {
      await mkdir(join(folder, 'pictures'))
      for (const [at, words] of SCENES.entries())
        await writeFile(join(folder, 'pictures', names[at] ?? ''), words)
      const whole = harbourPictures({ original, raw, composite, matched })
      await writeFile(join(folder, 'pictures.json'), JSON.stringify(whole))
    })

    it('brings the missing pictures, and the rows after them', async () => {
      const { lines } = await run([raw], folder)

      expect(sent).toEqual(['POST /pictures/missing', `PUT /pictures/${raw}`, 'PUT '])
      expect(lines[0]).toBe(
        '+ 24 cases, 4 models, 72 results, 3 recommendations; 1 of 4 pictures were new',
      )
    })

    it('asks for no picture when none is named', async () => {
      await writeFile(join(folder, 'pictures.json'), '{"models":[]}')

      await run([], folder)

      expect(sent).toEqual(['PUT '])
    })

    it('says who reads what, as a dry run', async () => {
      const { lines } = await run([], folder, '--dry-run')

      expect(lines.slice(1, 4)).toEqual([
        '  4 models and how they stand, which every member reads',
        '  24 cases, 72 results and 3 recommendations, which the owner alone opens',
        '  4 pictures, 0 MB, which the owner alone opens',
      ])
      expect(sent).toEqual(['POST /pictures/missing'])
    })
  })
})

describe('yarn studio benchmark standings', () => {
  const model = (id: string, passed: number, run: number) => ({
    ...harbourModel(id),
    standing: { ...standingOf([]), run, passed, costPerPassUsd: passed === 0 ? null : 0.048 },
  })
  const shown: Comparison = {
    mode: 'removal',
    caseCount: 8,
    models: [model('gannet', 3, 8), model('petrel', 5, 8), model('puffin', 0, 0)],
    chosen: { modelId: 'gannet', since: '2026-12-13T10:00:00.000Z' },
    recommended: {
      modelId: 'petrel',
      decidedAt: '2026-12-02T09:00:00.000Z',
      reasoning: 'It passes most.',
    },
    pair: { reference: 'gannet', other: 'petrel' },
    cases: [],
  }
  const standings = (...flags: string[]) => {
    const asked: string[] = []
    const answer = runCommand(['benchmark', 'standings', ...flags], async (url) => {
      asked.push(new URL(url instanceof Request ? url.url : url).search)
      return Response.json(shown)
    })
    return { asked, answer }
  }

  it('tells the models that ran, the best first, and which one works and which is recommended', async () => {
    const { asked, answer } = standings('--mode', 'removal')
    const { lines, json } = await answer

    expect(asked).toEqual(['?mode=removal'])
    expect(lines[0]).toBe('removal: 8 cases, 2 of 3 models ran')
    expect(lines[2]).toMatch(/^petrel +5 of 8 .*recommended/)
    expect(lines[3]).toMatch(/^gannet +3 of 8 .*at work/)
    expect(lines.at(-1)).toBe('petrel is recommended (2026-12-02): It passes most.')
    expect(json).toMatchObject({ mode: 'removal', caseCount: 8 })
  })

  it('asks which work, when none or another is named', async () => {
    await expect(standings().answer).rejects.toThrow('removal, edit or generate')
    await expect(standings('--mode', 'paint').answer).rejects.toThrow('removal, edit or generate')
  })
})
