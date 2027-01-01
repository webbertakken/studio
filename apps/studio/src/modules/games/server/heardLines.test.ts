// Rules: docs/specs/011-games/games.md, Sounds: a game's sounds stand beside its other lines, for whoever may hear them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Board } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, joinTeam, pushOf } from '../../audition/server/auditionGame.fixture'
import { gamesOf, harbourLights } from './houseGames.fixture'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let audition: ReturnType<typeof auditionOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let house: { id: string; key: string }
let sheet: { game: { id: string }; key: string }
let file: string

const board = async (who: object = owner, path = '') =>
  (await (await games.done(await games.call(path, who), 200)).json<Board>()).games

const linesOf = async (who?: object, path?: string) =>
  (await board(who, path)).map(({ name, lines }) => [name, lines.map((line) => line.id)])

const docks = async () =>
  (await board()).flatMap(({ lines }) => lines).find((line) => line.id === 'sound')!.items[0]!

const stops = async () =>
  (await docks()).results.map(({ stop, words, note }) => [stop, words, note])

const cast = (state: string, waits: string | null, endedAt: number | null) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO auditionCasting (id, gameId, momentId, subject, state, brief, work, result, waits, revision, busyUntil,
       again, stumbles, wakeAt, steppedAt, inFlight, wantsRoom, startedBy, startedAt, endedAt)
     SELECT ?, ?, 'boat.docks', 'sound', ?, '{}', '{}', '{}', ?, 0, 0, 0, 0, 0, 0, 0, 0, createdBy, 1000, ?
     FROM auditionGame`,
  )
    .bind(crypto.randomUUID(), sheet.game.id, state, waits, endedAt)
    .run()

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  audition = auditionOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  house = await games.addHouse(owner)
  sheet = await audition.add(owner.cookie)
  await audition.push(sheet.key)
  file = await audition.make(sheet.game.id, owner)
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('the sounds of a game', () => {
  it('read what was cast last without reading all that was ever cast', async () => {
    const { results } = await studio.env.STUDIO_DB.prepare(
      'EXPLAIN QUERY PLAN SELECT id FROM auditionCasting WHERE gameId = ? ORDER BY startedAt DESC LIMIT 40',
    )
      .bind('a')
      .all<{ detail: string }>()
    expect(results.map(({ detail }) => detail)).toEqual([
      expect.stringContaining('auditionCasting_newest_idx'),
    ])
  })

  it('are no row before anything was cast or chosen', async () => {
    expect(await linesOf()).toEqual([['Harbour Lights', []]])
  })

  it('say what is made for a moment now, and what it waits for', async () => {
    await cast('making', null, null)
    const now = async () => (await docks()).results.find((one) => one.stop === 'takes')?.now?.says
    expect(await now()).toBe('Takes are being made')
    await studio.env.STUDIO_DB.prepare(
      `UPDATE auditionCasting SET waits = 'No machine is on'`,
    ).run()
    expect(await now()).toBe('No machine is on')
    await studio.env.STUDIO_DB.prepare(`UPDATE auditionCasting SET endedAt = 2000`).run()
    expect(await now()).toBeUndefined()
  })

  it('go from takes to what was chosen, and to the game once it took them', async () => {
    const choose = (settled: boolean, revision: number) =>
      audition.choose(sheet.game.id, owner, 'boat.docks', { files: [file], settled, revision })
    const { picture } = { picture: (await docks()).results[0]?.pictures?.[0]?.file }
    expect(picture).toBe(Object.values((await pushOf()).files)[0])

    await audition.answerOf(await choose(false, 0), 200)
    expect(await stops()).toEqual([
      ['moment', undefined, undefined],
      ['takes', '1 take', undefined],
      ['chosen', 'Rope 0', 'not settled yet'],
    ])
    await audition.answerOf(await audition.byKey(sheet.key, 'GET', '/pull'), 200)
    expect(await stops()).toHaveLength(3)

    await audition.answerOf(await choose(true, 1), 200)
    expect((await stops()).at(-1)).toEqual(['chosen', 'Rope 0', undefined])
    await new Promise((resolve) => setTimeout(resolve, 5))
    await audition.answerOf(await audition.byKey(sheet.key, 'GET', '/pull'), 200)
    expect((await stops()).at(-1)).toEqual(['taken', 'The game has it', undefined])
  })

  it('show the songs of a place by their titles', async () => {
    const song = await audition.compose(sheet.game.id, owner)
    const { file: tide } = await audition.answerOf<{ file: string }>(song, 201)
    const chosen = { choice: { pool: [tide], settled: true }, revision: 0 }
    const kept = await audition.call(`/games/${sheet.game.id}/music/harbour`, {
      method: 'PUT',
      ...owner,
      body: JSON.stringify(chosen),
    })
    await audition.answerOf(kept, 200)
    const music = (await board()).flatMap(({ lines }) => lines).find((line) => line.id === 'music')
    expect(music?.items[0]?.results.find((one) => one.stop === 'chosen')?.words).toBe(
      'Rope and tide',
    )
    expect([music?.audition, music?.more]).toEqual([sheet.game.id, false])
  })

  it('stand with the game that names their sheet, and by themselves while none does', async () => {
    const alone = [['Harbour Lights', ['sound', 'music']]]
    expect(await linesOf()).toEqual(alone)
    expect(await linesOf(owner, `/${sheet.game.id}`)).toEqual(alone)
    await games.tellGames(house.key, harbourLights({ sheet: 'harbour-lights' }))
    expect(await linesOf()).toHaveLength(2)
    const tie = `/houses/${house.id}/sheets/${sheet.game.id}`
    await games.done(await games.send(owner, 'PUT', tie))
    expect(await linesOf()).toEqual([['Harbour Lights', ['views', 'sound', 'music']]])
    const { id } = (await board())[0]!
    expect(await linesOf(owner, `/${id}`)).toEqual([
      ['Harbour Lights', ['views', 'sound', 'music']],
    ])
  })

  it('make a game one with something to make, as a line of its own does', async () => {
    const bare = { id: 'old-mill', name: 'Old Mill', lines: [], agents: 0 }
    await games.done(await games.byKey(house.key, 'PUT', '/tell/games', { games: [bare] }))
    const makes = async () =>
      Object.fromEntries((await games.board(owner)).names.map((one) => [one.name, one.makes]))
    expect(await makes()).toEqual({ 'Harbour Lights': true, 'Old Mill': false })
  })

  it('are nowhere for a person without access', async () => {
    const stranger = await joinTeam(studio, owner.cookie, 'stranger@studio.test')
    expect(await board(stranger)).toEqual([])
    expect((await games.call(`/${sheet.game.id}`, stranger)).status).toBe(404)
  })
})
