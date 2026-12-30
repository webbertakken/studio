// Rules: audition.md, Music; The push: songs are filed for a place, chosen there, follow it, and go back to the game.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OpenGame, Pulled } from '../../../shared/audition/auditionApi'
import { docks, harbour, lamp, storm } from '../../../shared/audition/harbourLights.fixture'
import {
  OWNER_EMAIL,
  startStudioWorker,
  type StudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, joinTeam, mp3Of } from './auditionGame.fixture'

let studio: StudioWorker
let owner: { cookie: string }
let audition: ReturnType<typeof auditionOf>
let game: string
let key: string

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  audition = auditionOf(studio)
})
afterAll(async () => {
  await studio.dispose()
})
beforeEach(async () => {
  const added = await audition.add(owner.cookie)
  game = added.game.id
  key = added.key
  await audition.push(key)
})

const file = async (last = 1, moment = 'harbour'): Promise<string> =>
  (
    await audition.answerOf<{ file: string }>(
      await audition.compose(game, owner, { last, moment, title: `Tide ${last}` }),
      201,
    )
  ).file

const choose = (
  pool: readonly string[],
  { moment = 'harbour', settled = true, revision = 0, who = owner } = {},
) =>
  audition.call(`/games/${game}/music/${moment}`, {
    method: 'PUT',
    ...who,
    body: JSON.stringify({ choice: { pool, settled }, revision }),
  })

const open = async (): Promise<OpenGame> =>
  audition.answerOf(await audition.call(`/games/${game}`, owner), 200)
const pulled = async (): Promise<Pulled['music']> =>
  (await audition.answerOf<Pulled>(await audition.byKey(key, 'GET', '/pull'), 200)).music
const songOf = (name: string) => audition.byKey(key, 'GET', `/pull/songs/harbour/${name}`)

describe('the songs of a place', () => {
  it('stand in the order they were filed, each once, with what is said of it', async () => {
    const [first, second] = [await file(1), await file(2)]
    await audition.compose(game, owner, { last: 1, title: 'Low tide' })

    const { songs } = await open()
    expect(songs['harbour']?.map((one) => [one.file, one.title])).toEqual([
      [first, 'Low tide'],
      [second, 'Tide 2'],
    ])
    expect(songs['harbour']?.[0]).toMatchObject({ seconds: 120, level: -18.5, seed: 7 })
  })

  it('are chosen in the order they play, and never one that is not there', async () => {
    const [first, second] = [await file(1), await file(2)]

    expect((await choose([second, first])).status).toBe(200)
    expect((await open()).music['harbour']).toEqual({
      pool: [second, first],
      settled: true,
      revision: 1,
    })
    expect((await choose([`${'0'.repeat(64)}.mp3`], { revision: 1 })).status).toBe(400)
    expect((await choose([first, first], { revision: 1 })).status).toBe(400)
    expect((await choose([], { revision: 1 })).status).toBe(400)
  })

  it('are chosen once by a choice that is sent twice, as its answer may have got lost', async () => {
    const first = await file()
    expect(await (await choose([first])).json()).toEqual({ revision: 1 })
    expect(await (await choose([first])).json()).toEqual({ revision: 1 })
    expect((await choose([first], { settled: false })).status).toBe(409)
  })

  it('are refused on an older reading, and changed by nobody who may only listen', async () => {
    const first = await file()
    await choose([first])
    expect((await choose([], { settled: false })).status).toBe(409)

    const listener = await joinTeam(studio, owner.cookie, `${crypto.randomUUID()}@studio.test`)
    await audition.call(`/games/${game}/people/${listener.id}`, {
      method: 'PUT',
      ...owner,
      body: JSON.stringify({ may: 'listens' }),
    })
    const who = { cookie: listener.cookie }
    expect((await choose([], { settled: false, revision: 1, who })).status).toBe(403)
    expect((await audition.compose(game, who, { last: 3 })).status).toBe(403)
  })
})

describe('the game takes back', () => {
  it('a settled place with its songs, their words, model, seed and licence', async () => {
    const [first, second] = [await file(1), await file(2)]
    await choose([second], { settled: false })
    expect(await pulled()).toEqual([])
    expect((await songOf(second)).status).toBe(404)

    await choose([second], { revision: 1 })
    const [place] = await pulled()
    expect(place).toMatchObject({
      moment: 'harbour',
      songs: [{ file: second, title: 'Tide 2', seed: 7, model: 'ace-music-v1-flash' }],
    })
    expect(place?.songs[0]?.licence).toContain('ACE Music')
    expect(place?.songs[0]).not.toHaveProperty('shape')
    const answer = await songOf(second)
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(mp3Of(2))
    expect((await songOf(first)).status).toBe(404)
  })
})

describe('a push', () => {
  const quay = { ...harbour, id: 'quay', was: ['harbour'] }
  const pier = { ...quay, id: 'pier' }
  const calm = { ...storm, music: { ...storm.music, after: [] } }

  it('takes songs and choice along to a new name', async () => {
    const first = await file()
    await choose([first])
    await audition.push(key, { moments: [docks, lamp, quay, calm] })

    const { songs, music } = await open()
    expect(Object.keys(songs)).toEqual(['quay'])
    expect(music).toEqual({ quay: { pool: [first], settled: true, revision: 1 } })
  })

  it('gives both halves of a split place the whole of it, open again, and joins them to one', async () => {
    const first = await file()
    await choose([first])
    await audition.push(key, { moments: [docks, lamp, quay, pier, calm] })

    const split = await open()
    for (const half of ['quay', 'pier']) {
      expect(split.songs[half]).toHaveLength(1)
      expect(split.music[half]).toMatchObject({ pool: [first], settled: false })
    }
    await audition.push(key, {
      moments: [docks, lamp, { ...harbour, was: ['quay', 'pier'] }, calm],
    })
    const joined = await open()
    expect(joined.songs['harbour']).toHaveLength(1)
    expect(joined.music['harbour']).toMatchObject({ pool: [first], settled: false })
  })
})
