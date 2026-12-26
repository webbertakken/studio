// Rules: docs/specs/010-audition/audition.md, Sounds, "Other words": ten ideas a press, inside the free words of a day.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SoundIdea } from '../../../shared/audition/auditionApi'
import {
  DAILY_NEURON_BUDGET,
  SECOND_TEXT_MODEL,
  TEXT_MODEL,
} from '../../../shared/brainstorm/limits'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, joinTeam } from './auditionGame.fixture'

type Asked = { readonly messages: readonly { readonly content: string }[] }

const run = vi.fn<(model: string, input: Asked) => Promise<unknown>>()
const from = { name: 'Rope on wood', prompt: 'A wet rope thrown on planks. TrackType: SFX' }
const ideas = Array.from({ length: 10 }, (_, index) => [
  `Knot ${index}`,
  `A knot is pulled, ${index}`,
])
const written = { response: JSON.stringify({ ideas }), usage: { neurons: 35, prompt_tokens: 600 } }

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

const spent = async () => {
  const { results } = await studio.env.STUDIO_DB.prepare(
    'SELECT call, model, ok, neurons FROM brainstormWordCalls ORDER BY rowid',
  ).all()
  return results
}

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker({ AI: { run } as unknown as Ai })
  audition = auditionOf(studio)
  cookie = await studio.signIn(OWNER_EMAIL)
  const added = await audition.add(cookie)
  game = added.game.id
  await audition.push(added.key)
  await audition.make(game, { cookie }, { place: 4 })
})

beforeEach(async () => {
  run.mockReset().mockResolvedValue(written)
  await studio.env.STUDIO_DB.prepare('DELETE FROM brainstormWordCalls').run()
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('ten other ideas', () => {
  it('come from one call, which knows what the moment has, and is counted', async () => {
    const answer = await audition.answerOf<{ ideas: SoundIdea[] }>(await ask(), 200)

    expect(answer.ideas).toHaveLength(10)
    expect(answer.ideas[0]).toEqual({
      name: 'Knot 0',
      prompt: 'A knot is pulled, 0. TrackType: SFX',
    })
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0]?.[1].messages[1]?.content).toContain('He has these already: Rope 4.')
    expect(await spent()).toEqual([{ call: 'sounds', model: TEXT_MODEL, ok: 1, neurons: 35 }])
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
    const said = run.mock.calls[0]?.[1].messages[1]?.content ?? ''
    const names = /He has these already: (.*)\./.exec(said)?.[1]?.split(', ') ?? []
    expect(names.slice(0, 2)).toEqual(['Rope 4', 'Oar 11'])
    expect(names.at(-1)).toBe('Oar 69')
    expect(new Set(names).size).toBe(names.length)
    await studio.env.STUDIO_DB.prepare('DELETE FROM auditionTake WHERE place >= 30').run()
  })

  it('are asked for again when an answer does not read, and refused after the third', async () => {
    run.mockResolvedValue({ response: 'I would rather not.', usage: { neurons: 9 } })
    expect((await ask()).status).toBe(502)
    expect((await spent()).map((row) => row.model)).toEqual([
      TEXT_MODEL,
      TEXT_MODEL,
      SECOND_TEXT_MODEL,
    ])
  })

  it('stop before the free words of the day are spent, whoever spent them', async () => {
    await studio.env.STUDIO_DB.prepare(
      "INSERT INTO brainstormWordCalls (id, uid, day, call, model, ok, neurons, ms, createdAt) VALUES ('one', 'somebody', ?, 'angles', 'm', 1, ?, 1, '2026-01-01')",
    )
      .bind(new Date().toISOString().slice(0, 10), DAILY_NEURON_BUDGET)
      .run()

    const refused = await ask()
    expect(refused.status).toBe(429)
    expect((await refused.json<{ error: string }>()).error).toContain('used up')
    expect(run).not.toHaveBeenCalled()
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
    expect(run).not.toHaveBeenCalled()
  })

  it('leave no word of the game in a log', async () => {
    await ask()
    const lines = telemetry.entries.map((entry) => JSON.stringify(entry)).join('\n')
    expect(lines).toContain('words written')
    for (const secret of ['Harbour', 'boat.docks', 'rope', 'Rope', 'Knot'])
      expect(lines).not.toContain(secret)
  })
})
