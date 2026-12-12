import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isPlainObject } from '../../src/shared/kernel'
import type { MusicPrompt } from '../../src/shared/musicPrompts/musicPrompt'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { musicPromptCommands } from './musicPrompts'

const stored = (overrides: Partial<MusicPrompt>): MusicPrompt => ({
  id: 'aaaa1111-0000-0000-0000-000000000000',
  game: 'poker',
  title: 'Poker Lounge',
  trackName: 'poker-lounge',
  use: 'lobby',
  style: 'lounge jazz',
  lyrics: '[Instrumental]',
  exclude: 'vocals',
  notes: '',
  revision: 1,
  status: 'new',
  statusRevision: 1,
  updatedAt: '2026-10-17 20:00:00',
  updatedBy: 'agent-cli',
  ...overrides,
})

const LOUNGE = stored({})
const BIG_POT = stored({
  id: 'bbbb2222-0000-0000-0000-000000000000',
  title: 'Big Pot',
  trackName: 'big-pot',
  use: 'tension',
  revision: 3,
})

type Sent = { method: string; path: string; body: unknown }

/** Runs a command against a studio holding `prompts` for poker; returns the writes and the output. */
const run = async (argv: ReadonlyArray<string>, prompts: MusicPrompt[] = [LOUNGE, BIG_POT]) => {
  const sent: Sent[] = []
  const fetchImpl: typeof fetch = async (url, init) => {
    const target = new URL(url instanceof Request ? url.url : url)
    const path = target.pathname + target.search
    const method = init?.method ?? 'GET'
    if (method === 'GET' && path.startsWith('/api/v1/music/prompts?project=')) {
      return Response.json({ prompts })
    }
    if (method === 'GET' && path.endsWith('/revisions')) {
      return Response.json({ revisions: [] })
    }
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    sent.push({ method, path, body })
    if (method === 'DELETE') return Response.json({ deleted: 'x' })
    return Response.json(
      {
        prompt: { ...LOUNGE, ...(isPlainObject(body) ? body : {}), revision: 2 },
        changed: true,
      },
      {
        status: method === 'POST' && path === '/api/v1/music/prompts' ? 201 : 200,
      },
    )
  }
  const args = parseArgs(argv)
  const found = findCommand(musicPromptCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: () => undefined,
    openBrowser: async () => false,
  }
  const result = await found.command.run(context)
  return { sent, lines: result.lines }
}

const promptsFile = (prompts: unknown): string => {
  const file = join(mkdtempSync(join(tmpdir(), 'music-prompts-')), 'prompts.json')
  writeFileSync(file, JSON.stringify(prompts))
  return file
}

const FILE_LOUNGE = {
  title: 'Poker Lounge',
  use: 'lobby',
  style: 'lounge jazz',
  lyrics: '[Instrumental]',
  exclude: 'vocals',
}

describe('music-prompts list', () => {
  it('lists a game’s prompts: track, use, status and revision', async () => {
    const { lines } = await run(['music-prompts', 'list', 'poker'])

    expect(lines.join('\n')).toMatch(/poker-lounge\s+lobby\s+new\s+r1/)
    expect(lines.join('\n')).toMatch(/big-pot\s+tension\s+new\s+r3/)
  })

  it('says so when a game has none', async () => {
    const { lines } = await run(['music-prompts', 'list', 'chess'], [])

    expect(lines).toEqual([
      'No music prompts for chess. Add them: yarn studio music-prompts put chess --file prompts.json',
    ])
  })
})

describe('music-prompts put', () => {
  it('creates new tracks, edits changed ones from their revision, and leaves equal ones', async () => {
    const file = promptsFile([
      FILE_LOUNGE,
      {
        title: 'Big Pot',
        use: 'tension',
        style: 'tense jazz',
        lyrics: '[Instrumental]',
        exclude: 'vocals',
      },
      { title: 'Velvet Room', use: 'lobby', style: 'soft jazz' },
    ])

    const { sent, lines } = await run(['music-prompts', 'put', 'poker', '--file', file])

    expect(sent).toEqual([
      {
        method: 'PATCH',
        path: `/api/v1/music/prompts/${BIG_POT.id}`,
        body: {
          title: 'Big Pot',
          use: 'tension',
          style: 'tense jazz',
          lyrics: '[Instrumental]',
          exclude: 'vocals',
          notes: '',
          revision: 3,
        },
      },
      {
        method: 'POST',
        path: '/api/v1/music/prompts',
        body: {
          project: 'poker',
          title: 'Velvet Room',
          use: 'lobby',
          style: 'soft jazz',
          lyrics: '',
          exclude: '',
          notes: '',
        },
      },
    ])
    expect(lines).toEqual([
      '= poker-lounge unchanged',
      '~ big-pot edited (r3 -> r4)',
      '+ velvet-room created',
    ])
  })

  it('shows each change with --dry-run and sends nothing', async () => {
    const file = promptsFile([
      { ...FILE_LOUNGE, notes: 'warmer' },
      { title: 'New One', use: 'match', style: 'jazz' },
    ])

    const { sent, lines } = await run([
      'music-prompts',
      'put',
      'poker',
      '--file',
      file,
      '--dry-run',
    ])

    expect(sent).toEqual([])
    expect(lines).toEqual([
      '~ poker-lounge would be edited (r1 -> r2)',
      '+ new-one would be created',
      'dry run; nothing was sent',
    ])
  })

  it.each([
    ['not JSON', 'nope', /not a JSON array/],
    ['not an array', JSON.stringify({ title: 'x' }), /not a JSON array/],
    [
      'an invalid prompt',
      JSON.stringify([{ ...FILE_LOUNGE, style: 'x'.repeat(1001) }]),
      /prompt 1 \(Poker Lounge\): style is over 1000/,
    ],
    [
      'a missing title',
      JSON.stringify([{ use: 'lobby', style: 'x' }]),
      /prompt 1: title is required/,
    ],
    [
      'one track twice',
      JSON.stringify([FILE_LOUNGE, { ...FILE_LOUNGE, title: 'poker lounge' }]),
      /poker-lounge twice/,
    ],
  ])('refuses a file with %s before sending anything', async (_, content, message) => {
    const file = join(mkdtempSync(join(tmpdir(), 'music-prompts-')), 'prompts.json')
    writeFileSync(file, content)

    await expect(run(['music-prompts', 'put', 'poker', '--file', file])).rejects.toThrow(message)
  })

  it('needs --file', async () => {
    await expect(run(['music-prompts', 'put', 'poker'])).rejects.toThrow(/Missing --file/)
  })
})

describe('music-prompts show, status and delete', () => {
  it('shows every field of a track found by its track name', async () => {
    const { lines } = await run(['music-prompts', 'show', 'poker', 'big-pot'])

    expect(lines[0]).toBe('Big Pot (big-pot) tension, new, r3')
    expect(lines).toContain('style: lounge jazz')
  })

  it.each([
    ['its title', 'Big Pot'],
    ['an id prefix', 'bbbb2'],
  ])('finds a track by %s', async (_, reference) => {
    const { sent } = await run(['music-prompts', 'status', 'poker', reference, 'used'])

    expect(sent).toEqual([
      {
        method: 'POST',
        path: `/api/v1/music/prompts/${BIG_POT.id}/status`,
        body: { status: 'used' },
      },
    ])
  })

  it('refuses an unknown track, naming the game’s tracks', async () => {
    await expect(run(['music-prompts', 'show', 'poker', 'nope'])).rejects.toThrow(
      /No music prompt nope in poker; its tracks: poker-lounge, big-pot/,
    )
  })

  it('refuses a status other than new, copied, used or uploaded before sending', async () => {
    await expect(run(['music-prompts', 'status', 'poker', 'big-pot', 'done'])).rejects.toThrow(
      /new, copied, used or uploaded/,
    )
  })

  it('deletes a track, or only says it would with --dry-run', async () => {
    const dry = await run(['music-prompts', 'delete', 'poker', 'big-pot', '--dry-run'])
    const done = await run(['music-prompts', 'delete', 'poker', 'big-pot'])

    expect(dry.sent).toEqual([])
    expect(dry.lines).toEqual(['- big-pot would be deleted (dry run; nothing was sent)'])
    expect(done.sent).toEqual([
      { method: 'DELETE', path: `/api/v1/music/prompts/${BIG_POT.id}`, body: null },
    ])
    expect(done.lines).toEqual(['- big-pot deleted'])
  })
})
