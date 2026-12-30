// Rules: audition.md, Narration; The push: what is written is kept by moment, follows it, and goes back to the game whole.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OpenGame, Pulled } from '../../../shared/audition/auditionApi'
import { docks, harbour, lamp, storm } from '../../../shared/audition/harbourLights.fixture'
import {
  type StudioWorker,
  OWNER_EMAIL,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, joinTeam } from './auditionGame.fixture'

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

const home = {
  id: 'docks.a',
  words: { en: 'Home at last.' },
  over: { en: 'Home, and dry. Mostly dry.' },
}
const gap = { id: 'own-1', words: { en: 'Mind the gap.' }, isAdded: true }

const write = (
  lines: readonly object[],
  { moment = 'boat.docks', settled = true, revision = 0, who = owner } = {},
) =>
  audition.call(`/games/${game}/scripts/${moment}`, {
    method: 'PUT',
    ...who,
    body: JSON.stringify({ choice: { lines, settled }, revision }),
  })

const scripts = async (): Promise<OpenGame['scripts']> =>
  (await audition.answerOf<OpenGame>(await audition.call(`/games/${game}`, owner), 200)).scripts

const pulled = async (): Promise<Pulled['scripts']> =>
  (await audition.answerOf<Pulled>(await audition.byKey(key, 'GET', '/pull'), 200)).scripts

describe("the narrator's lines", () => {
  it('are kept as they were written, and refused on an older reading', async () => {
    expect(await scripts()).toEqual({})
    expect((await write([home], { settled: false })).status).toBe(200)
    expect(await scripts()).toEqual({
      'boat.docks': {
        lines: [{ ...home, voices: {}, isAdded: false, isOut: false }],
        settled: false,
        revision: 1,
      },
    })
    expect((await write([gap])).status).toBe(409)
    expect((await write([gap], { revision: 1 })).status).toBe(200)
    // Sent again, as its answer may have got lost, it is the same choice.
    expect(await (await write([gap], { revision: 1 })).json()).toEqual({ revision: 2 })
    expect((await write([home], { revision: 1 })).status).toBe(409)
  })

  it('belong to a moment that speaks', async () => {
    for (const moment of ['lamp.lit', 'nowhere'])
      expect((await write([], { moment })).status).toBe(404)
  })

  it('refuse a line that stands in them twice, or has no words', async () => {
    expect((await write([home, home])).status).toBe(400)
    expect((await write([{ ...home, words: { en: '' } }])).status).toBe(400)
  })

  it('are written by who may choose, and by nobody else', async () => {
    const listener = await joinTeam(studio, owner.cookie, 'listener@studio.test')
    const who = { cookie: listener.cookie }
    expect((await write([home], { who })).status).toBe(404)
    await audition.call(`/games/${game}/people/${listener.id}`, {
      method: 'PUT',
      ...owner,
      body: JSON.stringify({ may: 'listens' }),
    })
    expect((await write([home], { who })).status).toBe(403)
    expect(await scripts()).toEqual({})
  })
})

describe('what a game takes back', () => {
  it('is every settled moment whole: its own lines, those written anew, added and left out', async () => {
    await write([home, { id: 'docks.b', isOut: true }, gap], { settled: false })
    expect(await pulled()).toEqual([])
    await write([home, { id: 'docks.b', isOut: true }, gap], { revision: 1 })
    expect(await pulled()).toMatchObject([
      {
        moment: 'boat.docks',
        lines: [
          { id: 'docks.a', words: { en: 'Home at last.' }, written: ['en'], isOut: false },
          { id: 'docks.b', written: [], isOut: true },
          { id: 'own-1', words: { en: 'Mind the gap.' }, isAdded: true },
        ],
      },
    ])
  })
})

describe('a push', () => {
  const quay = { ...docks, id: 'boat.quay', was: ['boat.docks'] }
  const pier = { ...docks, id: 'boat.pier', was: ['boat.docks'], narration: undefined }

  it('takes what was written along to a new name', async () => {
    await write([home])
    await audition.push(key, { moments: [quay, lamp, harbour, storm] })
    expect(await scripts()).toMatchObject({ 'boat.quay': { settled: true, lines: [home] } })
    expect(Object.keys(await scripts())).toEqual(['boat.quay'])
  })

  it('opens it again in both halves of a split moment, and in a joined one', async () => {
    await write([home])
    await audition.push(key, { moments: [quay, pier, lamp, harbour, storm] })
    const split = await scripts()
    for (const half of ['boat.quay', 'boat.pier'])
      expect(split[half]).toMatchObject({ settled: false, lines: [home] })
    expect((await write([home, gap], { moment: 'boat.quay', revision: 1 })).status).toBe(200)
    const joined = { ...docks, was: ['boat.quay', 'boat.pier'] }
    await audition.push(key, { moments: [joined, lamp, harbour, storm] })
    const together = (await scripts())['boat.docks']
    expect(together?.settled).toBe(false)
    expect(together?.lines.map((one) => one.id).toSorted()).toEqual(['docks.a', 'own-1'])
  })
})
