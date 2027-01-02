// Rules: docs/specs/011-games/games.md, Questions: what a game asks is answered yes or no, and stands from then on.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Asks, Feedback, Item, Result, Stock } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, joinTeam } from '../../audition/server/auditionGame.fixture'
import { gamesOf, harbourLights, pictureName } from './houseGames.fixture'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let mate: { cookie: string }
let mateId: string
let house: { id: string; key: string }
let game: string
let file: string

const LINE = { id: 'postcards', name: 'Postcards', stops: [{ id: 'card', name: 'The card' }] }
const ASKS = { words: 'Hang this one up?', yes: 'Hang it', no: 'Leave it' }

const card = (id: string, minute: number, results?: readonly Result[]) => ({
  id,
  name: `Card ${id}`,
  at: `2030-01-02T10:0${minute}:00.000Z`,
  results: results ?? [{ stop: 'card', pictures: [{ file }], asks: ASKS }],
  parcel: { files: [file], data: {} },
})

const byKey = (method: string, path: string, body?: unknown) =>
  games.byKey(house.key, method, path, body)
const tellLine = (line: object = LINE) => byKey('PUT', '/tell/harbour-lights/lines/postcards', line)
const tell = (items: readonly object[], gone: readonly string[] = []) =>
  byKey('PUT', '/tell/harbour-lights/items', { line: 'postcards', items, gone })

const sql = (text: string) => studio.env.STUDIO_DB.prepare(text).run()

const mateMay = async (may: 'looks' | 'steers') =>
  games.done(
    await games.send(owner, 'PUT', `/houses/${house.id}/people/${mateId}`, { may, game: null }),
  )

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  house = await games.addHouse(owner)
  file = await pictureName()
  await games.tellGames(house.key, harbourLights())
  await games.done(await games.sendFile(house.key))
  game = (await games.board(owner)).games[0]!.id
  const joined = await joinTeam(studio, owner.cookie, 'mate@studio.test')
  mate = { cookie: joined.cookie }
  mateId = joined.id
  await mateMay('looks')
})

beforeEach(async () => {
  for (const table of ['gameWord', 'gameParcel', 'gameItem'])
    await studio.env.STUDIO_DB.prepare(`DELETE FROM ${table}`).run()
  await games.done(await tellLine())
  await games.done(await tell([card('a', 3), card('b', 2), card('c', 1)]))
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

const sayOf = (item: string, yes: boolean, who: object = owner) =>
  games.send(who, 'POST', `/${game}/lines/postcards/items/${item}/words`, {
    kind: 'answer',
    stop: 'card',
    yes,
  })

const answer = async (item: string, yes: boolean) => {
  const said = await games.done(await sayOf(item, yes), 201)
  return (await said.json<{ word: { id: string; words: string; state: string } }>()).word
}

const stock = async () => {
  const asked = await games.done(await byKey('GET', '/stock/harbour-lights/postcards'), 200)
  return (await asked.json<Stock>()).items
}

const standing = async () =>
  (await stock()).map(
    (one) => `${one.item}: ${one.answer === null ? 'none' : String(one.answer.yes)}`,
  )

const next = async (query: string) => {
  const found = await games.call(`/${game}/lines/postcards/next?${query}`, owner)
  return (await (await games.done(found, 200)).json<{ item: Item | null }>()).item?.id ?? null
}

type Counted = { lines: { id: string; asks: Asks | null }[] }
const counts = async () => {
  const [shown] = (await games.board(owner)).games as unknown as readonly Counted[]
  return shown?.lines.map(({ id, asks }) => [id, asks])
}

describe('what a game asks', () => {
  it('stands the moment it is answered, in the words of the button', async () => {
    const word = await answer('a', true)
    expect(word).toMatchObject({ words: 'Hang it', state: 'plays', yes: true })
    await answer('b', false)
    expect(await standing()).toEqual(['a: true', 'b: false', 'c: none'])
  })

  it('is answered anew in the stead of the last answer, and may be taken back', async () => {
    await answer('a', true)
    const word = await answer('a', false)
    expect(await standing()).toContain('a: false')
    await games.done(await games.send(owner, 'DELETE', `/${game}/words/${word.id}`))
    expect(await standing()).toContain('a: none')
    expect((await games.send(owner, 'DELETE', `/${game}/words/${word.id}`)).status).toBe(409)
  })

  it('is no errand: no keeper is handed it, and it waits in no queue', async () => {
    await answer('a', true)
    const lease = { by: 'Lane 1', seconds: 60, games: ['harbour-lights'] }
    expect(await (await byKey('POST', '/words/take', lease)).json()).toEqual({ word: null })
    expect((await (await byKey('GET', '/feedback')).json<Feedback>()).houses).toEqual([])
  })

  it('is counted for its line, and for no line that asks nothing', async () => {
    await answer('a', true)
    await answer('b', false)
    expect(await counts()).toEqual([
      ['views', null],
      ['postcards', { waits: 1, yes: 1, no: 1 }],
    ])
  })

  it('leads on to the next that waits, and back to those that were answered so', async () => {
    await answer('b', true)
    expect(await next('answered=not')).toBe('a')
    expect(await next('answered=not&after=a')).toBe('c')
    expect(await next('answered=not&after=c')).toBe('a')
    expect(await next('answered=yes')).toBe('b')
    expect(await next('answered=no')).toBeNull()
  })

  it('is answered by whoever steers, where something is asked', async () => {
    expect((await sayOf('a', true, mate)).status).toBe(403)
    await games.done(await tell([card('a', 3, [{ stop: 'card', pictures: [{ file }] }])]))
    expect((await sayOf('a', true)).status).toBe(404)
  })

  it('is answered in person: an agent neither answers nor takes an answer back', async () => {
    const agent = await agentOf(studio, owner.cookie)
    expect((await sayOf('b', true, agent)).status).toBe(403)
    const { id } = await answer('a', true)
    expect((await sayOf('a', false, agent)).status).toBe(403)
    expect((await games.send(agent, 'DELETE', `/${game}/words/${id}`)).status).toBe(403)
    expect(await standing()).toEqual(['a: true', 'b: none', 'c: none'])
  })

  it('tells the game whether the owner answered, and nobody else changes what the owner answered', async () => {
    await mateMay('steers')
    await games.done(await sayOf('a', false, mate), 201)
    await games.done(await sayOf('b', false, mate), 201)
    expect((await stock()).map((one) => one.answer?.byOwner)).toEqual([false, false, undefined])
    const { id } = await answer('a', true)
    expect((await sayOf('a', false, mate)).status).toBe(409)
    expect((await games.send(mate, 'DELETE', `/${game}/words/${id}`)).status).toBe(409)
    expect(await standing()).toEqual(['a: true', 'b: false', 'c: none'])
    expect((await stock()).map((one) => one.answer?.byOwner)).toEqual([true, false, undefined])
    await mateMay('looks')
  })

  it("keeps the owner's answer when another person's came in at the same moment", async () => {
    await mateMay('steers')
    await games.done(await sayOf('a', false, mate), 201)
    await mateMay('looks')
    await sql("UPDATE gameWord SET state = 'withdrawn'")
    await answer('a', true)
    await sql("UPDATE gameWord SET state = 'plays', saidAt = saidAt + 60000 WHERE yes = 0")
    expect(await stock()).toMatchObject([{ answer: { yes: true, byOwner: true } }, {}, {}])
  })

  it('is asked anew when its item went and comes back: the answer went along', async () => {
    await answer('a', true)
    await answer('b', true)
    await games.done(await tell([], ['a']))
    await games.done(await tell([card('a', 3)]))
    expect(await standing()).toEqual(['a: none', 'b: true', 'c: none'])
    await games.done(await byKey('DELETE', '/tell/harbour-lights/lines/postcards'))
    await games.done(await tellLine())
    await games.done(await tell([card('b', 2)]))
    expect(await standing()).toEqual(['b: none'])
  })

  it('is asked at one stop of an item at most', async () => {
    const stops = [...LINE.stops, { id: 'wall', name: 'The wall' }]
    await games.done(await tellLine({ ...LINE, stops }))
    const twice = card('a', 3, [
      { stop: 'card', asks: ASKS },
      { stop: 'wall', asks: ASKS },
    ])
    const refused = await tell([twice])
    expect(refused.status).toBe(422)
    expect(await refused.text()).toContain('a: asks at more than one stop')
  })
})

describe('a line that is told by itself', () => {
  const lines = async () => (await counts())?.map(([id]) => id)

  it('stays as its game is told again, and goes with its items', async () => {
    await games.tellGames(house.key, harbourLights({ agents: 5 }))
    expect(await lines()).toEqual(['views', 'postcards'])
    await games.done(await byKey('DELETE', '/tell/harbour-lights/lines/postcards'))
    expect(await lines()).toEqual(['views'])
    await games.done(await tellLine())
    expect(await standing()).toEqual([])
  })

  it('stands in the stead of one by its id that is told with the game', async () => {
    await games.done(await tellLine({ ...LINE, name: 'Cards' }))
    const told = harbourLights()
    await games.tellGames(house.key, { ...told, lines: [...told.lines, LINE] })
    expect(await lines()).toEqual(['views', 'postcards'])
    const [shown] = (await games.board(owner)).games as unknown as { lines: { name?: string }[] }[]
    expect(shown?.lines[1]?.name).toBe('Cards')
    await games.tellGames(house.key, harbourLights())
  })

  it('is refused under an address of another line, and as a seventh; one that is none goes not', async () => {
    expect((await tellLine({ ...LINE, id: 'posters' })).status).toBe(400)
    const others = ['one', 'two', 'three', 'four', 'five', 'six']
    const answers: number[] = []
    for (const id of others)
      answers.push((await byKey('PUT', `/tell/harbour-lights/lines/${id}`, { ...LINE, id })).status)
    expect(answers).toEqual([204, 204, 204, 204, 204, 422])
    for (const id of others.slice(0, 5))
      await games.done(await byKey('DELETE', `/tell/harbour-lights/lines/${id}`))
    expect((await byKey('DELETE', '/tell/harbour-lights/lines/views')).status).toBe(404)
  })
})
