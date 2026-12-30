// Rules: docs/specs/010-audition/audition.md, Sounds, "Other words": ten ideas a press, written by Claude.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SoundIdea } from '../../../shared/audition/auditionApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import { runaInTests } from '../../../test/worker/runa'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, joinTeam } from './auditionGame.fixture'

let write: () => string
const runa = runaInTests(() => write())
const from = { name: 'Rope on wood', prompt: 'A wet rope thrown on planks. TrackType: SFX' }
const ideas = Array.from({ length: 10 }, (_, index) => [
  `Knot ${index}`,
  `A knot is pulled, ${index}`,
])
const written = JSON.stringify({ ideas })

let studio: StudioWorker
let audition: ReturnType<typeof auditionOf>
let telemetry: TelemetrySinkHandle
let cookie: string
let game: string

const ask = (who = cookie, moment = 'boat.docks', body: object = { from, far: 0.5 }) =>
  audition.call(`/games/${game}/sounds/${moment}/ideas`, {
    method: 'POST',
    cookie: who,
    body: JSON.stringify(body),
  })

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker(runa.env)
  runa.knows((path, init) => studio.request(path, init))
  audition = auditionOf(studio)
  cookie = await studio.signIn(OWNER_EMAIL)
  const added = await audition.add(cookie)
  game = added.game.id
  await audition.push(added.key)
  await audition.make(game, { cookie }, { place: 4 })
})

beforeEach(() => {
  write = () => written
  runa.told.length = 0
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('ten other ideas', () => {
  it('come from one call, which knows what the moment has', async () => {
    const answer = await audition.answerOf<{ ideas: SoundIdea[] }>(await ask(), 200)

    expect(answer.ideas).toHaveLength(10)
    expect(answer.ideas[0]).toEqual({
      name: 'Knot 0',
      prompt: 'A knot is pulled, 0. TrackType: SFX',
    })
    expect(runa.told).toHaveLength(1)
    expect(runa.told[0]?.messages[1]?.content).toContain('He has these already: Rope 4.')
  })

  it('know the thirty and the latest that were made since, each name once', async () => {
    const madeAt = (place: number, name: string, at: number) =>
      studio.env.STUDIO_DB.prepare(
        `INSERT INTO auditionTake (gameId, momentId, file, place, name, prompt, model, seed, madeBy, madeAt)
         SELECT gameId, momentId, ?, ?, ?, prompt, model, seed, madeBy, ? FROM auditionTake LIMIT 1`,
      ).bind(`${name}.wav`, place, name, at)
    await studio.env.STUDIO_DB.batch([
      ...Array.from({ length: 70 }, (_, index) =>
        madeAt(39 - (index % 10), `Oar ${index}`, index + 1),
      ),
      madeAt(30, 'Rope 4, try 1', 71),
      madeAt(31, 'Rope 4, try 2', 72),
    ])
    await ask()
    const said = runa.told[0]?.messages[1]?.content ?? ''
    const names = /He has these already: (.*)\./.exec(said)?.[1]?.split(', ') ?? []
    expect(names.slice(0, 2)).toEqual(['Rope 4', 'Oar 11'])
    expect(names.at(-1)).toBe('Oar 69')
    expect(new Set(names).size).toBe(names.length)
    await studio.env.STUDIO_DB.prepare('DELETE FROM auditionTake WHERE place >= 30').run()
  })

  it('are asked for again when an answer does not read, and refused after the second', async () => {
    write = () => 'I would rather not.'
    expect((await ask()).status).toBe(502)
    expect(runa.told).toHaveLength(2)
  })

  it('are for who may choose, for a moment with a sound', async () => {
    const friend = await joinTeam(studio, cookie, 'friend@studio.test')
    expect((await ask(friend.cookie)).status).toBe(404)
    await audition.call(`/games/${game}/people/${friend.id}`, {
      method: 'PUT',
      cookie,
      body: JSON.stringify({ may: 'listens' }),
    })
    expect((await ask(friend.cookie)).status).toBe(403)
    expect((await ask(cookie, 'storm')).status).toBe(404)
    expect((await ask(cookie, 'boat.docks', { from, far: 2 })).status).toBe(400)
    expect(runa.told).toEqual([])
  })

  it('leave no word of the game in a log', async () => {
    await ask()
    const lines = telemetry.entries.map((entry) => JSON.stringify(entry)).join('\n')
    expect(lines).toContain('words were asked')
    for (const secret of ['Harbour', 'boat.docks', 'rope', 'Rope', 'Knot'])
      expect(lines).not.toContain(secret)
  })
})
