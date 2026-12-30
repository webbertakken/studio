// Rules: docs/specs/010-audition/castings.md, The API and the command. The commands run against a whole studio, as an
// agent whose person owns it.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { agentOf, joinTeam } from '../../src/modules/audition/server/auditionGame.fixture'
import { castingStudio } from '../../src/modules/audition/server/castings/test/castingStudio'
import { CueSheet } from '../../src/shared/audition/cueSheet'
import { harbour as harbourAtNight } from '../../src/shared/audition/harbourLights.fixture'
import type { CastingLine, WholeCasting } from '../../src/shared/casting/castingApi'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand } from '../registry'
import { auditionCommands } from './audition'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: Awaited<ReturnType<typeof harbour.game>>
let agent: string
let said: string[]
/** What happens while a command waits. */
let pause: (milliseconds: number) => Promise<void>

const tokenOf = async (cookie: string) => {
  const { headers } = await agentOf(harbour.studio, cookie)
  return new Headers(headers).get('authorization')?.replace('Bearer ', '') ?? ''
}

const runAs = async (token: string, ...argv: string[]) => {
  const args = parseArgs(['audition', ...argv])
  const found = findCommand(auditionCommands, args.positionals)
  if (found === null) throw new Error('no such command')
  const fetchImpl: typeof fetch = (url, init) => {
    const { pathname, search } = new URL(url instanceof Request ? url.url : url)
    return harbour.studio.request(`${pathname}${search}`, init)
  }
  const client = new StudioClient('https://studio.test', { get: async () => token }, fetchImpl)
  return found.command.run({
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => client,
    tokenFile: new TokenFile(),
    fetchImpl,
    say: (line) => said.push(line),
    pause: (milliseconds) => pause(milliseconds),
    openBrowser: async () => false,
  })
}
const run = async (...argv: string[]) => {
  const { lines, json } = await runAs(agent, ...argv)
  return { text: lines.join('\n'), json }
}
const doneCasting = async () => {
  await run('cast', game.id, 'boat.docks')
  const [line] = ((await run('castings', game.id)).json as { items: CastingLine[] }).items
  await harbour.finish(line?.id ?? '')
  return line?.id ?? ''
}

beforeAll(async () => {
  harbour = await castingStudio()
  await harbour.setJudge(true)
  agent = await tokenOf(harbour.owner.cookie)
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  said = []
  pause = async () => undefined
  await harbour.db.batch([
    harbour.db.prepare('DELETE FROM graphicsJobs'),
    harbour.db.prepare(
      `UPDATE auditionCasting SET endedAt = 1, state = 'stopped', inFlight = 0, wantsRoom = 0`,
    ),
  ])
  game = await harbour.game()
})

describe('which game is meant', () => {
  it('is said by its id or how that begins, and by its name while one alone has it', async () => {
    const { json } = await run('games')
    expect((json as { items: { id: string }[] }).items.map((one) => one.id)).toContain(game.id)

    expect((await run('castings', game.id.slice(0, 8))).text).toBe('No castings')
    await harbour.game()
    await expect(run('castings', 'harbour lights')).rejects.toThrow('name one by its id')
    await expect(run('castings', 'nowhere')).rejects.toThrow('No game nowhere')
  })

  it('is none of a person without access', async () => {
    const { cookie } = await joinTeam(harbour.studio, harbour.owner.cookie, 'skipper@studio.test')
    const stranger = await tokenOf(cookie)

    await expect(runAs(stranger, 'castings', game.id)).rejects.toThrow('No game')
    expect((await runAs(stranger, 'games')).lines[0]).toContain('No games')
  })
})

describe('casting by command', () => {
  it('begins at the moments that are named, and says how to wait for them', async () => {
    const { text, json } = await run('cast', game.id, 'boat.docks')

    expect(json).toMatchObject({ begun: [{ moment: 'boat.docks', subject: 'sound' }], running: [] })
    expect(text).toContain(`yarn studio audition castings ${game.id.slice(0, 8)} --wait`)
    expect((await run('cast', game.id, 'boat.docks')).text).toContain('runs already: boat.docks')
    expect((await run('cast', game.id, 'boat.docks', '--anew')).json).toMatchObject({
      begun: [{ moment: 'boat.docks' }],
    })
  })

  it('begins with the songs that lie at a place, and says so where none does', async () => {
    await game.push({
      moments: [{ ...game.moment('boat.sails'), music: harbourAtNight.music }],
    })
    const filed = ['cast', game.id, 'boat.sails', '--filed'] as const
    await expect(run(...filed)).rejects.toThrow('No song lies at boat.sails yet')
    await expect(run(...filed, '--from', 'Tide')).rejects.toThrow('--filed at all that lie there')

    await harbour.audition.compose(game.id, harbour.owner, { moment: 'boat.sails' })
    expect((await run(...filed)).json).toMatchObject({
      begun: [{ moment: 'boat.sails', subject: 'music' }],
    })
  })

  it('casts whatever is still open, sounds and songs each, but for what the game cannot play yet', async () => {
    const waits = { ...game.moment('fog.horn'), waits: 'the fog' }
    await game.push({
      moments: [
        game.moment('boat.docks'),
        { ...game.moment('boat.sails'), music: harbourAtNight.music },
        waits,
      ],
    })
    const file = await harbour.audition.make(game.id, harbour.owner)
    await harbour.audition.choose(game.id, harbour.owner, 'boat.docks', { files: [file] })

    const { json } = await run('cast', game.id, '--open')

    expect((json as { begun: object[] }).begun).toMatchObject([
      { moment: 'boat.sails', subject: 'sound' },
      { moment: 'boat.sails', subject: 'music' },
    ])
  })

  it('begins at a sound that is there', async () => {
    await harbour.audition.make(game.id, harbour.owner, { prompt: 'A wet rope on planks.' })

    await run('cast', game.id, 'boat.docks', '--from', 'Rope 0')

    const { json } = await run('show', game.id, 'boat.docks')
    expect((json as WholeCasting).passes[0]?.ideas[0]?.prompt).toContain('A wet rope on planks')
  })

  it.each([
    [['cast', 'GAME'], 'Name the moments'],
    [['cast', 'GAME', 'boat.docks', '--open'], 'Name the moments'],
    [['cast', 'GAME', 'boat.lost'], 'no moment boat.lost'],
    [['cast', 'GAME', 'boat.docks', '--for', 'music'], 'anything to cast'],
    [['cast', 'GAME', 'boat.docks', '--for', 'noise'], '--for is sound or music'],
    [['cast', 'GAME', 'boat.docks', '--from', 'Nothing'], 'No sound or song Nothing'],
    [['castings', 'GAME', '--wait', 'long'], '--wait takes whole seconds'],
    [['refuse', 'GAME', 'boat.docks'], 'Missing the sound'],
    [['words', 'GAME', 'boat.docks', '--from', 'Rope'], 'Missing --wish'],
  ])('sends nothing for %j', async (argv, why) => {
    const placed = argv.map((word) => (word === 'GAME' ? game.id : word))

    await expect(run(...placed)).rejects.toThrow(why)
    expect(await harbour.jobs()).toEqual([])
  })
})

describe('waiting for castings', () => {
  it('ends when all are done, with what each came to', async () => {
    pause = async () => {
      const [line] = ((await run('castings', game.id)).json as { items: CastingLine[] }).items
      await harbour.finish(line?.id ?? '')
    }

    const { text, json } = await run('cast', game.id, 'boat.docks', '--wait')

    expect(text).toContain('10 sounds of')
    expect((json as { items: CastingLine[] }).items).toMatchObject([{ state: 'done' }])
  })

  it('gives up after its time, and says what is still open and how to go on', async () => {
    await run('cast', game.id, 'boat.docks')

    await expect(run('castings', game.id, '--wait', '30')).rejects.toThrow(
      /1 of 1 castings are not done after 30 s[^]*boat\.docks/u,
    )
    expect(said.join()).toContain('First pass')
  })
})

describe('what a casting came to', () => {
  it('is told whole: what it asked, what it shows and why, and why the others are out', async () => {
    const id = await doneCasting()

    const { text } = await run('show', game.id, id.slice(0, 8))

    expect(text).toContain('The 10 it shows:')
    expect(text).toMatch(/meets best/u)
    expect(text).toMatch(/Left out:\n {2}(?:others were better|of an idea|too alike)/u)
    expect((await run('castings', game.id, 'boat.docks')).text).toContain('10 sounds of')
  })

  it('may be ended, and has what it left out brought back', async () => {
    const id = await doneCasting()
    const { json } = await run('show', game.id, id)
    const out = (json as WholeCasting).takes.find((one) => !one.isListed)

    expect((await run('rescue', game.id, 'boat.docks', out?.id ?? '')).json).toEqual({
      file: out?.file,
    })

    await run('cast', game.id, 'boat.docks')
    expect((await run('stop', game.id, 'boat.docks')).json).toMatchObject({ state: 'stopped' })
    expect((await run('show', game.id, id)).json).toMatchObject({ id, state: 'done' })
  })
})

describe('steering by command', () => {
  it('makes a wish, lists the wishes and takes one back', async () => {
    const { json } = await run('wish', game.id, 'drier, less metal', '--moment', 'boat.docks')
    await run('wish', game.id, 'slower', '--for', 'music')
    const { id } = json as { id: string }

    expect((await run('wish', game.id)).text).toMatch(
      /boat\.docks\s+sound\s+drier, less metal\n.*the whole game\s+music\s+slower/u,
    )
    await run('wish', game.id, '--take-back', id.slice(0, 8))
    expect((await run('wish', game.id)).text).not.toContain('drier')
  })

  it('turns a sound down with a reason, and takes that back', async () => {
    await harbour.audition.make(game.id, harbour.owner)

    await run('refuse', game.id, 'boat.docks', 'Rope 0', '--why', 'ugly')

    expect((await run('refuse', game.id)).text).toMatch(/boat\.docks.*Rope 0\s+ugly/u)
    await run('refuse', game.id, 'boat.docks', 'Rope 0', '--take-back')
    expect((await run('refuse', game.id)).text).toBe('Nothing was turned down')
    await expect(run('refuse', game.id, 'boat.docks', 'Rope 0', '--why', 'loud')).rejects.toThrow(
      '--why is one of wrong, ugly, tiring, alike',
    )
  })

  it('writes the words of a sound anew by a wish', async () => {
    await harbour.audition.make(game.id, harbour.owner)

    const { text } = await run(
      'words',
      game.id,
      'boat.docks',
      '--from',
      'Rope 0',
      '--wish',
      'drier',
    )

    expect(text).toMatch(/^was {2}Rope 0: A wet rope thrown on planks\.\nnow {2}Rope 0: .*drier/u)
  })
})

describe('the guide an agent follows', () => {
  const guide = () =>
    readFile(
      join(import.meta.dirname, '../../../../docs/instructions/casting-sounds-and-songs.md'),
      'utf8',
    )

  it('shows a sheet that reads', async () => {
    const [, example = ''] = /```json\n(.*?)\n```/su.exec(await guide()) ?? []

    expect(CueSheet.read(JSON.parse(example))).toMatchObject({ ok: true })
  })

  it('names only commands there are', async () => {
    const named = [...(await guide()).matchAll(/yarn studio audition ([a-z]+)/gu)].map(
      ([, one]) => one,
    )

    expect(new Set(named)).toEqual(new Set(auditionCommands.map(({ path }) => path[1])))
  })
})
