// Rules: audition.md, Money: a line is counted before it is said, never past the ceiling, one press is paid for once,
// and nobody pays but a person who may choose.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenGame, Pulled, SaidLine } from '../../../shared/audition/auditionApi'
import { docks, lamp } from '../../../shared/audition/harbourLights.fixture'
import {
  OWNER_EMAIL,
  startStudioWorker,
  type StudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, auditionOf, joinTeam } from './auditionGame.fixture'
import { CHARACTERS_MOST } from './recordings'

const VOICE = 'https://api.elevenlabs.io/v1/text-to-speech/'
const keeper = {
  id: 'keeper',
  name: 'The keeper',
  maker: 'elevenlabs',
  voice: 'keeper-1',
  model: 'eleven_v4',
  speaks: ['en'],
}
const whispered = { ...docks, narration: { ...docks.narration, direction: '[whispers]' } }
const WORDS = 'Home at last.'
/** The direction for the voice and a space are sent, and counted. */
const COST = '[whispers] '.length + WORDS.length

/** An MP3 as short as one frame's head, told apart by its last byte. */
const mp3 = (last: number) =>
  new Uint8Array([0xff, 0xfb, 0x90, 0x00, ...Array.from({ length: 60 }, () => 0), last])

type Who = Parameters<ReturnType<typeof auditionOf>['call']>[1]

let studio: StudioWorker
let audition: ReturnType<typeof auditionOf>
let owner: { cookie: string }
let game: string
let key: string
const speak = vi.fn<(url: string, body: unknown) => Promise<Response>>()
const original = globalThis.fetch

const say = (
  id: string,
  {
    who = owner,
    words = WORDS,
    language = 'en',
  }: Partial<{ who: Who; words: string; language: string }> = {},
) =>
  audition.call(`/games/${game}/scripts/boat.docks/lines/docks.a/say`, {
    method: 'POST',
    ...who,
    body: JSON.stringify({ id, language, words }),
  })
const voice = async (): Promise<{ standing: string; left: number }> =>
  audition.answerOf(await audition.call(`/games/${game}/voice`, owner), 200)

beforeAll(async () => {
  studio = await startStudioWorker({ ELEVENLABS_API_KEY: 'a-key' })
  audition = auditionOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    return url.startsWith(VOICE) ? speak(url, init?.body) : original(input, init)
  })
})
afterAll(async () => {
  vi.unstubAllGlobals()
  await studio.dispose()
})
beforeEach(async () => {
  const added = await audition.add(owner.cookie)
  game = added.game.id
  key = added.key
  await audition.push(key, { voices: [keeper], moments: [whispered, lamp] })
  let turn = 0
  speak.mockImplementation(
    async () => new Response(mp3((turn += 1)), { headers: { 'character-cost': String(COST) } }),
  )
})
afterEach(async () => {
  speak.mockReset()
  await studio.env.STUDIO_DB.prepare('DELETE FROM auditionRecording').run()
})

describe('a line that is said again', () => {
  it('is sent with its direction, counted, and stands in the game', async () => {
    const id = crypto.randomUUID()
    const { recording, left } = await audition.answerOf<SaidLine>(await say(id), 201)
    const [url, body] = speak.mock.calls[0]!
    expect(url).toContain('/text-to-speech/keeper-1')
    expect(JSON.parse(body as string)).toEqual({
      text: `[whispers] ${WORDS}`,
      model_id: 'eleven_v4',
    })
    expect(left).toBe(CHARACTERS_MOST - COST)
    const { recordings } = await audition.answerOf<OpenGame>(
      await audition.call(`/games/${game}`, owner),
      200,
    )
    expect(recordings).toEqual([recording])
    expect(recording).toMatchObject({ line: 'docks.a', language: 'en', words: WORDS })
    const heard = await audition.call(`/games/${game}/files/${recording.file}`, owner)
    expect(heard.headers.get('content-type')).toBe('audio/mpeg')
  })

  it('is paid for once, however often the same press arrives', async () => {
    const id = crypto.randomUUID()
    const first = await audition.answerOf<SaidLine>(await say(id), 201)
    expect(await audition.answerOf<SaidLine>(await say(id), 201)).toEqual(first)
    expect(speak).toHaveBeenCalledTimes(1)
  })

  it('goes back to the game with its settled moment, and only then', async () => {
    const { recording } = await audition.answerOf<SaidLine>(await say(crypto.randomUUID()), 201)
    const voices = { en: { file: recording.file, words: WORDS } }
    const keep = (settled: boolean, revision: number) =>
      audition.call(`/games/${game}/scripts/boat.docks`, {
        method: 'PUT',
        ...owner,
        body: JSON.stringify({
          choice: { lines: [{ id: 'docks.a', words: { en: WORDS }, voices }], settled },
          revision,
        }),
      })
    const pull = () => audition.byKey(key, 'GET', '/pull/lines/boat.docks/docks.a/en')
    expect((await keep(false, 0)).status).toBe(200)
    expect((await pull()).status).toBe(404)
    expect((await keep(true, 1)).status).toBe(200)
    expect(new Uint8Array(await (await pull()).arrayBuffer())).toEqual(mp3(1))
    const { scripts } = await audition.answerOf<Pulled>(
      await audition.byKey(key, 'GET', '/pull'),
      200,
    )
    expect(scripts[0]?.lines[0]).toMatchObject({ id: 'docks.a', said: ['en'] })
  })
})

describe('the ceiling', () => {
  const spend = (characters: number) =>
    studio.env.STUDIO_DB.prepare(
      `INSERT INTO auditionRecording SELECT 'spent', ?, 'x', 'en', 'x', 'x', 'x', 'x', ?, 'failed', NULL, id, 0 FROM user LIMIT 1`,
    )
      .bind(game, characters)
      .run()

  it('lets the last characters be said, and not one more', async () => {
    await spend(CHARACTERS_MOST - COST)
    expect((await voice()).left).toBe(COST)
    expect((await say(crypto.randomUUID(), { words: `${WORDS}!` })).status).toBe(429)
    expect(speak.mock.calls.filter(([url]) => url.includes('keeper-1'))).toEqual([])
    expect((await say(crypto.randomUUID())).status).toBe(201)
    expect((await voice()).left).toBe(0)
  })

  it('is never passed by two presses at once', async () => {
    await spend(CHARACTERS_MOST - COST)
    const both = await Promise.all([say(crypto.randomUUID()), say(crypto.randomUUID())])
    expect(both.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 429])
    expect(speak).toHaveBeenCalledTimes(1)
  })

  it('gets back what was refused, and not what may have been said', async () => {
    speak.mockResolvedValueOnce(new Response('no', { status: 401 }))
    expect((await say(crypto.randomUUID())).status).toBe(502)
    expect((await voice()).left).toBe(CHARACTERS_MOST)
    speak.mockReset().mockRejectedValueOnce(new Error('the line went dead'))
    expect((await say(crypto.randomUUID())).status).toBe(502)
    speak.mockResolvedValue(new Response('', { status: 404 }))
    expect((await voice()).left).toBe(CHARACTERS_MOST - COST)
  })
})

describe('who may have a line said', () => {
  it('is a person who may choose: no agent, no listener, nobody without access', async () => {
    const agent = await agentOf(studio, owner.cookie)
    expect((await say(crypto.randomUUID(), { who: agent })).status).toBe(403)
    const listener = await joinTeam(studio, owner.cookie, `${crypto.randomUUID()}@studio.test`)
    const who = { cookie: listener.cookie }
    expect((await say(crypto.randomUUID(), { who })).status).toBe(404)
    await audition.call(`/games/${game}/people/${listener.id}`, {
      method: 'PUT',
      ...owner,
      body: JSON.stringify({ may: 'listens' }),
    })
    expect((await say(crypto.randomUUID(), { who })).status).toBe(403)
    expect((await audition.call(`/games/${game}/voice`, who)).status).toBe(403)
    expect(speak).not.toHaveBeenCalled()
  })

  it('has it in a language the voice speaks', async () => {
    expect((await say(crypto.randomUUID(), { language: 'nl' })).status).toBe(400)
    expect(speak).not.toHaveBeenCalled()
  })
})

describe('the voice', () => {
  it('is asked for nothing to learn whether the key may ask', async () => {
    for (const [status, standing] of [
      [404, 'ready'],
      [401, 'not_allowed'],
      [403, 'not_allowed'],
      [400, 'unreachable'],
      [500, 'unreachable'],
    ] as const) {
      speak.mockResolvedValueOnce(new Response('', { status }))
      expect(await voice()).toMatchObject({ standing, left: CHARACTERS_MOST })
    }
    expect(speak.mock.calls.every(([url]) => url.includes('0'.repeat(20)))).toBe(true)
  })

  it('says why it refused a line, in words that tell what to do', async () => {
    const used = JSON.stringify({ detail: { status: 'quota_exceeded', message: 'too much' } })
    for (const [body, status, why] of [
      ['{}', 401, 'The studio’s key may not ask for a voice'],
      [used, 401, 'The voice’s account has no characters left'],
      [used, 400, 'The voice’s account has no characters left'],
      ['{}', 418, 'The voice refused this line (418)'],
    ] as const) {
      speak.mockResolvedValueOnce(new Response(body, { status }))
      const answer = await say(crypto.randomUUID())
      expect(await audition.answerOf<{ error: string }>(answer, 502)).toMatchObject({ error: why })
    }
  })
})
