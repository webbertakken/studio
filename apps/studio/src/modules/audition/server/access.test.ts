// Rules: docs/specs/010-audition/audition.md, Who may open a game: a member without access learns nothing of it, wherever
// they look.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AUDITION_FOLDER, type GameLine, type OpenGame } from '../../../shared/audition/auditionApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, appFor, auditionOf, joinTeam, PICTURE, pushOf } from './auditionGame.fixture'

/** Words of the game that nobody without access may read anywhere. */
const SECRETS = ['Harbour', 'harbour-lights', 'boat.docks', 'rope', 'Rope', 'ferry']

type Who = { cookie?: string; headers?: Record<string, string> }

let studio: StudioWorker
let audition: ReturnType<typeof auditionOf>
let telemetry: TelemetrySinkHandle
let owner: Who
let agent: Who
let stranger: Who & { id: string }
let friend: Who & { id: string }
let game: string
let key: string
let file: string

const games = async (who: Who) =>
  (
    await audition.answerOf<{ items: GameLine[] }>(await audition.call('/games', who), 200)
  ).items.map(({ id, may }) => ({ id, may }))

const give = (may: string) =>
  audition.call(`/games/${game}/people/${friend.id}`, {
    method: 'PUT',
    ...owner,
    body: JSON.stringify({ may }),
  })

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  audition = auditionOf(studio)
  const cookie = await studio.signIn(OWNER_EMAIL)
  owner = { cookie }
  agent = await agentOf(studio, cookie)
  stranger = await joinTeam(studio, cookie, 'stranger@studio.test')
  friend = await joinTeam(studio, cookie, 'friend@studio.test')
  const added = await audition.add(cookie)
  game = added.game.id
  key = added.key
  await audition.push(key)
  file = await audition.make(game, agent)
  await audition.choose(game, agent, 'boat.docks', { files: [file] })
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('a member without access', () => {
  const asked = (): readonly (readonly [string, string, object?])[] => [
    ['GET', `/games/${game}`],
    ['GET', `/games/${game}/files/${file}`],
    ['GET', `/games/${game}/people`],
    ['POST', `/games/${game}/key`],
    ['POST', `/games/${game}/takes`, {}],
    ['PUT', `/games/${game}/sounds/boat.docks`, { choice: {}, revision: 0 }],
    ['POST', `/games/${game}/sounds/boat.docks/ideas`, {}],
    [
      'PUT',
      `/games/${game}/scripts/boat.docks`,
      { choice: { lines: [], settled: true }, revision: 0 },
    ],
    ['GET', `/games/${game}/voice`],
    ['POST', `/games/${game}/songs`, {}],
    ['PUT', `/games/${game}/music/harbour`, { choice: { pool: [], settled: false }, revision: 0 }],
    [
      'POST',
      `/games/${game}/scripts/boat.docks/lines/docks.a/say`,
      { id: crypto.randomUUID(), language: 'en', words: 'Home at last.' },
    ],
    ['PUT', `/games/${game}/people/${stranger.id}`, { may: 'chooses' }],
    ['DELETE', `/games/${game}/people/${stranger.id}`],
  ]

  const answersTo = (who: Who, inPlaceOf: string) =>
    Promise.all(
      asked().map(async ([method, path, body]) => {
        const response = await audition.call(path.replace(game, inPlaceOf), {
          method,
          ...who,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
        return `${response.status} ${await response.text()}`
      }),
    )

  it('gets the answer of a game that does not exist, and so does their agent', async () => {
    const nowhere = await answersTo(stranger, crypto.randomUUID())
    expect(new Set(nowhere)).toEqual(new Set(['404 {"error":"No such game","code":"not_found"}']))
    expect(await answersTo(stranger, game)).toEqual(nowhere)
    expect(await answersTo(await agentOf(studio, stranger.cookie!), game)).toEqual(nowhere)
    expect(await games(stranger)).toEqual([])
  })

  it('and so does an app that acts for the owner, who has access by being the owner', async () => {
    const { id } = await (await studio.request('/api/v1/me', owner)).json<{ id: string }>()
    const app = await appFor(studio, id)
    expect(new Set(await answersTo(app, game))).toEqual(
      new Set(['404 {"error":"No such game","code":"not_found"}']),
    )
    expect(await games(app)).toEqual([])
  })

  it('learns nothing signed out either, whether the game is there or not', async () => {
    const signedOut = await answersTo({}, game)
    expect(signedOut.every((one) => one.startsWith('401 '))).toBe(true)
    expect(await answersTo({}, crypto.randomUUID())).toEqual(signedOut)
    expect((await audition.call('/games')).status).toBe(401)
  })

  it('finds its files under no address of the public download', async () => {
    for (const name of [file, Object.values((await pushOf()).files)[0]]) {
      const answer = await studio.request(
        `/api/v1/generation/assets/audition/${game}/${name}`,
        stranger,
      )
      expect(answer.status).toBe(404)
      expect(await answer.text()).not.toContain(game)
    }
  })

  it('reads nothing of it in any list, search or log of the studio', async () => {
    const lists = [
      '/api/v1/library/items',
      '/api/v1/library/items?words=rope',
      '/api/v1/library/bursts',
      '/api/v1/generation/jobs/all',
      '/api/v1/generation/workers',
      '/api/v1/generation/logs',
      '/api/v1/sfx/jobs',
      '/api/v1/music/jobs',
      '/api/v1/playground/images',
      '/api/v1/hosted/hosted/providers',
      '/api/v1/review/queues',
      '/api/v1/agents/audit',
      '/api/v1/deliveries?asset=audition/sound/rope',
      '/api/v1/apps',
      '/api/v1/members',
    ]
    const read = await Promise.all(
      lists.map(async (path) => `${path} ${await (await studio.request(path, stranger)).text()}`),
    )
    const said = read.map((one) => one.slice(one.indexOf(' ') + 1)).join('\n')
    for (const secret of [...SECRETS, game]) expect(said).not.toContain(secret)
  })

  it('and no log line of the studio names it', () => {
    const lines = telemetry.entries.map((entry) => JSON.stringify(entry)).join('\n')
    expect(lines).toContain(game)
    for (const secret of [...SECRETS, key, file]) expect(lines).not.toContain(secret)
  })

  it('leaves no trace in the audit log that every member reads', async () => {
    const rows = await studio.env.STUDIO_DB.prepare('SELECT * FROM studioAuditLog').all()
    expect(JSON.stringify(rows.results)).not.toContain('audition')
  })
})

describe('a sound being made', () => {
  const API = '/api/v1/generation'

  it('is its maker’s alone, in the queue, in the Library and as a file', async () => {
    const queued = await studio.request(`${API}/jobs/create`, {
      method: 'POST',
      ...agent,
      body: JSON.stringify({
        projectId: AUDITION_FOLDER,
        model: 'stable-audio-3-small-sfx',
        task: { kind: 'sound', prompt: 'A wet rope thrown on planks.', seconds: 1, seed: 1 },
      }),
    })
    const { id } = await audition.answerOf<{ id: string }>(queued, 201)
    const reads = (who: Who) =>
      Promise.all(
        [`/jobs/${id}`, `/jobs/${id}/file`].map(
          async (path) => (await studio.request(API + path, who)).status,
        ),
      )
    const shown = async (who: Who, path: string) => (await studio.request(path, who)).text()

    expect(await reads(owner)).toEqual([200, 404])
    await studio.env.STUDIO_ASSETS.put(`audition/sound/${id}/latest.wav`, 'a rope')
    await studio.env.STUDIO_DB.prepare(
      "UPDATE graphicsJobs SET status = 'done', resultExt = 'wav', completedAt = updatedAt WHERE id = ?",
    )
      .bind(id)
      .run()

    expect(await reads(owner)).toEqual([200, 200])
    expect(await shown(owner, `${API}/jobs/${id}/file`)).toBe('a rope')
    expect(await reads(stranger)).toEqual([404, 404])
    expect(await reads({})).toEqual([401, 401])
    for (const path of [
      `${API}/jobs/all`,
      '/api/v1/library/items',
      `${API}/jobs?projectId=audition`,
    ])
      expect(await shown(stranger, path)).not.toMatch(new RegExp(`rope|${id}`))
    expect((await studio.request(`${API}/assets/audition/sound/${id}/latest.wav`)).status).toBe(404)
  })
})

describe('access', () => {
  it('is checked without the sheet, which is large', async () => {
    const prepared = vi.spyOn(studio.env.STUDIO_DB, 'prepare')
    await audition.answerOf(await audition.call('/games', owner), 200)
    const heard = await audition.call(`/games/${game}/files/${file}`, owner)
    const asked = prepared.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => /"auditionGame"/.test(sql))
    prepared.mockRestore()

    expect(heard.status).toBe(200)
    expect(asked).toHaveLength(2)
    for (const sql of asked) expect(sql).not.toMatch(/"(?:sheet|files)"/)
  })

  it('lets a person listen, then choose, and ends at once', async () => {
    await audition.answerOf(await give('listens'), 200)
    expect(await games(friend)).toEqual([{ id: game, may: 'listens' }])
    const heard = await audition.call(`/games/${game}/files/${file}`, friend)
    expect(heard.status).toBe(200)
    expect(heard.headers.get('cache-control')).toBe('private, no-cache')
    const seen = heard.headers.get('etag')!
    const ask = () =>
      audition.call(`/games/${game}/files/${file}`, {
        ...friend,
        headers: { 'if-none-match': seen },
      })
    expect((await ask()).status).toBe(304)
    const refused = await audition.choose(game, friend, 'boat.docks', {
      files: [file],
      revision: 1,
    })
    expect(refused.status).toBe(403)

    await give('chooses')
    const chosen = await audition.choose(game, friend, 'boat.docks', { files: [file], revision: 1 })
    expect(await chosen.json()).toEqual({ revision: 2 })

    await audition.call(`/games/${game}/people/${friend.id}`, { method: 'DELETE', ...owner })
    expect((await ask()).status).toBe(404)
    expect(await games(friend)).toEqual([])
  })

  it('is given and taken back by the owner in person, never by an agent', async () => {
    expect(await games(agent)).toEqual([{ id: game, may: 'owns' }])
    const byAgent = await audition.call(`/games/${game}/people/${friend.id}`, {
      method: 'PUT',
      ...agent,
      body: JSON.stringify({ may: 'chooses' }),
    })
    expect(byAgent.status).toBe(403)
    const keyByAgent = await audition.call(`/games/${game}/key`, { method: 'POST', ...agent })
    expect(keyByAgent.status).toBe(403)
    for (const who of [agent, friend])
      expect(
        (await audition.call('/games', { method: 'POST', ...who, body: '{"name":"A game"}' }))
          .status,
      ).toBe(403)
    const nobody = await audition.call(`/games/${game}/people/nobody`, {
      method: 'PUT',
      ...owner,
      body: '{"may":"listens"}',
    })
    expect(nobody.status).toBe(404)
  })

  it('lists who has it, for the owner', async () => {
    await give('chooses')
    const listed = await audition.call(`/games/${game}/people`, owner)
    expect(await listed.json()).toMatchObject({ items: [{ id: friend.id, may: 'chooses' }] })
  })
})

describe('choosing', () => {
  it('refuses a choice made on an older one, and a sound that was never made there', async () => {
    const before = await audition.answerOf<OpenGame>(
      await audition.call(`/games/${game}`, owner),
      200,
    )
    const { revision } = before.sounds['boat.docks']!
    const late = await audition.choose(game, owner, 'boat.docks', {
      files: [file],
      settled: false,
      revision: revision - 1,
    })
    expect(late.status).toBe(409)
    const strange = await audition.choose(game, owner, 'lamp.lit', { files: [file] })
    expect(strange.status).toBe(400)
  })

  it('takes a choice that is sent twice once, so that a lost answer makes it nobody else’s', async () => {
    const before = await audition.answerOf<OpenGame>(
      await audition.call(`/games/${game}`, owner),
      200,
    )
    const { revision } = before.sounds['boat.docks']!
    const send = (settled: boolean) =>
      audition.choose(game, owner, 'boat.docks', { files: [file], settled, revision })
    expect(await (await send(false)).json()).toEqual({ revision: revision + 1 })
    expect(await (await send(false)).json()).toEqual({ revision: revision + 1 })
    expect((await send(true)).status).toBe(409)
  })

  it('keeps every sound that was made while refining, however many', async () => {
    const files = Array.from(
      { length: 120 },
      (_, index) => `${String(index).padStart(64, '0')}.wav`,
    )
    await studio.env.STUDIO_DB.batch(
      files.map((name, index) =>
        studio.env.STUDIO_DB.prepare(
          `INSERT INTO auditionTake (gameId, momentId, file, place, name, prompt, model, seed, madeBy, madeAt)
           SELECT gameId, 'lamp.lit', ?, ?, name, prompt, model, seed, madeBy, madeAt FROM auditionTake LIMIT 1`,
        ).bind(name, 30 + (index % 10)),
      ),
    )
    const more = files.map((take, index) => ({
      id: `row${Math.floor(index / 10)}.${index % 10}`,
      take,
      name: `Rope ${index}`,
      row: {
        id: `row${Math.floor(index / 10)}`,
        way: 'words',
        from: 'Rope',
        source: { take: files[0], semitones: -3, stretch: 1.2 },
        far: 0.4,
        at: 1_766_600_000_000 + index,
      },
    }))
    const kept = await audition.call(`/games/${game}/sounds/lamp.lit`, {
      method: 'PUT',
      ...owner,
      body: JSON.stringify({ choice: { pool: [], more, settled: false }, revision: 0 }),
    })
    expect(kept.status).toBe(200)
    const { sounds } = await audition.answerOf<OpenGame>(
      await audition.call(`/games/${game}`, owner),
      200,
    )
    expect(sounds['lamp.lit']?.more).toMatchObject(more)
  })

  it('refuses a ninth sound, one twice, and a settled moment without a sound', async () => {
    const nine = Array.from({ length: 9 }, () => file)
    for (const files of [nine, [file, file], []])
      expect(
        (await audition.choose(game, owner, 'boat.docks', { files, revision: 9 })).status,
      ).toBe(400)
  })

  it('refuses a take that is no form, no sound, or without its words', async () => {
    const post = (body: FormData | string) =>
      audition.call(`/games/${game}/takes`, { method: 'POST', ...owner, body })
    expect((await post('{}')).status).toBe(400)
    const form = new FormData()
    form.set('take', '{}')
    form.set('file', new File([PICTURE], 'rope.wav'))
    expect((await post(form)).status).toBe(400)
    form.set(
      'take',
      '{"moment":"lamp.lit","place":0,"name":"Rope","prompt":"Rope","model":"m","seed":null}',
    )
    expect((await post(form)).status).toBe(415)
  })
})
