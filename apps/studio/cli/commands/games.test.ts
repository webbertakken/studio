// Rules: docs/specs/011-games/games.md, Pending feedback: an agent reads what waits, with a house's key too.
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Feedback } from '../../src/shared/games/gamesApi'
import { TokenFile } from '../client/index'
import { runCli } from '../main'

const WORD: Feedback['houses'][number]['words'][number] = {
  id: 'w1',
  kind: 'verdict',
  stop: 'photo',
  place: null,
  take: null,
  words: 'The lamp looks pasted on',
  rating: 'so-so',
  yes: null,
  reach: 'item',
  by: 'Ada',
  mine: false,
  byAgent: false,
  at: '2030-01-02T10:00:00.000Z',
  state: 'said',
  heldBy: null,
  says: null,
  endedAt: null,
  game: { id: 'g1', slug: 'harbour-lights', name: 'Harbour Lights' },
  line: 'views',
  item: 'ferry',
  itemName: 'The ferry',
  played: { found: [12], hints: 0, missed: 0, wrong: [[1, 40, 60]] },
}

const run = async (argv: readonly string[], houses: Feedback['houses']) => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-cli-games-'))
  await writeFile(join(folder, 'key'), 'sgk_quay\n')
  const [out, error, sent]: [string[], string[], (string | null)[]] = [[], [], []]
  const named = argv.map((one) => (one === 'KEY' ? join(folder, 'key') : one))
  const code = await runCli([...named, '--studio', 'https://studio.test'], {
    out: (text) => out.push(text),
    error: (text) => error.push(text),
    fetchImpl: async (_url, init) => {
      sent.push(new Headers(init?.headers).get('authorization'))
      return Response.json({ houses })
    },
    tokenFile: new TokenFile(join(folder, 'token')),
    openBrowser: async () => false,
  })
  return { code, out: out.join('\n'), error: error.join('\n'), sent }
}

describe('games feedback', () => {
  const quay = { id: 'h1', name: 'Quayside', words: [WORD] }

  it('says what waits, where it was said, and who has it', async () => {
    const { code, out, sent } = await run(['games', 'feedback', '--key', 'KEY'], [quay])
    expect(code).toBe(0)
    expect(sent).toEqual(['Bearer sgk_quay'])
    expect(out).toContain('Quayside: 1 pending')
    expect(out).toContain('harbour-lights/views/ferry/photo  2030-01-02 10:00  verdict, by Ada')
    expect(out).toContain('so-so; The lamp looks pasted on; looked wrong in the second at 40,60 %')
  })

  it('is of one house when it is named, and says when nothing waits', async () => {
    const all = ['games', 'feedback', 'quayside', '--key', 'KEY']
    expect((await run(all, [{ ...quay, name: 'Other' }])).out).toBe('Nothing is pending')
    expect((await run(all, [quay])).out).toContain('Quayside')
  })

  it('sends nothing without a key that can be read', async () => {
    const { code, sent } = await run(['games', 'feedback', '--key', '/nowhere/key'], [])
    expect([code, sent]).toEqual([2, []])
  })
})
