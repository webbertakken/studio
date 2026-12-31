// Rules: docs/specs/011-games/games.md, Who may see and steer: one game or a whole house, and to anybody else it is not there.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { House } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, appFor, auditionOf, joinTeam } from '../../audition/server/auditionGame.fixture'
import { gamesOf, harbourLights, pictureName, viewOf } from './houseGames.fixture'

type Who = { cookie?: string; headers?: Record<string, string> }

const WISH = { kind: 'wish', words: 'Warmer light', reach: 'item' }

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: Who
let friend: Who & { id: string }
let house: { id: string; key: string }
let elsewhere: { id: string; key: string }
let harbour: string
let file: string

const named = async (who: Who) =>
  (await games.board(who)).games.map(({ name, may }) => `${name}: ${may}`)

const give = (who: Who, may: string, game: string | null, at = house.id) =>
  games.send(who, 'PUT', `/houses/${at}/people/${friend.id}`, { may, game })

const withdraw = (game: string | null) =>
  games.send(
    owner,
    'DELETE',
    `/houses/${house.id}/people/${friend.id}${game === null ? '' : `?game=${game}`}`,
  )

const steer = async (who: Who) =>
  (await games.send(who, 'POST', `/${harbour}/lines/views/items/ferry/words`, WISH)).status

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  const cookie = await studio.signIn(OWNER_EMAIL)
  owner = { cookie }
  friend = await joinTeam(studio, cookie, 'friend@studio.test')
  house = await games.addHouse(owner)
  elsewhere = await games.addHouse(owner, 'Elsewhere')
  await games.tellGames(house.key, harbourLights(), harbourLights({ id: 'pier', name: 'Pier' }))
  await games.tellGames(elsewhere.key, harbourLights({ id: 'far', name: 'Far away' }))
  await games.done(await games.sendFile(house.key))
  file = await pictureName()
  await games.done(await games.tellItems(house.key, [viewOf(file)]))
  harbour = (await games.board(owner)).games.find((one) => one.name === 'Harbour Lights')!.id
})

beforeEach(() => studio.env.STUDIO_DB.prepare('DELETE FROM gameGrant').run())

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('access to games', () => {
  it('is the owner’s to every game, and nobody else’s by default', async () => {
    expect(await named(owner)).toEqual(['Far away: owns', 'Harbour Lights: owns', 'Pier: owns'])
    expect(await named(friend)).toEqual([])
    expect((await games.call('')).status).toBe(401)
  })

  it('answers a stranger as if the game were not there', async () => {
    const paths = [`/${harbour}`, `/${harbour}?pages=2`, `/${harbour}/files/${file}`]
    const answers = await Promise.all(
      paths.flatMap((path) => [
        games.call(path, friend).then(async (one) => [one.status, await one.text()]),
        games
          .call(path.replace(harbour, crypto.randomUUID()), friend)
          .then(async (one) => [one.status, await one.text()]),
      ]),
    )
    expect(new Set(answers.map((one) => JSON.stringify(one))).size).toBe(1)
    expect([answers[0]?.[0], await steer(friend)]).toEqual([404, 404])
  })

  it('of one game opens that one alone', async () => {
    await games.done(await give(owner, 'looks', harbour))
    expect(await named(friend)).toEqual(['Harbour Lights: looks'])
    expect((await games.call(`/${harbour}/files/${file}`, friend)).status).toBe(200)
    expect(await steer(friend)).toBe(403)
  })

  it('of a whole house opens the games that come later too, and no other house', async () => {
    await games.done(await give(owner, 'steers', null))
    await games.tellGames(house.key, harbourLights({ id: 'later', name: 'Later' }))
    expect(await named(friend)).toEqual(['Harbour Lights: steers', 'Later: steers', 'Pier: steers'])
    expect(await steer(friend)).toBe(201)
    await studio.env.STUDIO_DB.prepare(`DELETE FROM houseGame WHERE slug = 'later'`).run()
  })

  it('is the wider of two grants', async () => {
    await games.done(await give(owner, 'looks', null))
    await games.done(await give(owner, 'steers', harbour))
    expect(await named(friend)).toEqual(['Harbour Lights: steers', 'Pier: looks'])
    await games.done(await give(owner, 'steers', null))
    await games.done(await give(owner, 'looks', harbour))
    expect(await named(friend)).toEqual(['Harbour Lights: steers', 'Pier: steers'])
  })

  it('ends at once when it is withdrawn, for the person’s agent too', async () => {
    const agent = await agentOf(studio, friend.cookie!)
    await games.done(await give(owner, 'steers', null))
    await games.done(await give(owner, 'looks', harbour))
    expect(await named(agent)).toEqual(['Harbour Lights: steers', 'Pier: steers'])
    await games.done(await withdraw(null))
    expect(await named(agent)).toEqual(['Harbour Lights: looks'])
    await games.done(await withdraw(harbour))
    expect([await named(agent), await named(friend)]).toEqual([[], []])
  })

  it('is given by the owner in person alone', async () => {
    const agent = await agentOf(studio, owner.cookie!)
    for (const who of [friend, agent]) {
      const tried = await Promise.all([
        give(who, 'steers', null),
        games.send(who, 'GET', '/houses'),
        games.send(who, 'POST', '/houses', { name: 'Mine' }),
        games.send(who, 'POST', `/houses/${house.id}/key`),
        games.send(who, 'DELETE', `/houses/${house.id}/people/${friend.id}`),
      ])
      expect(tried.map((one) => one.status)).toEqual([403, 403, 403, 403, 403])
    }
  })

  it('is of a member, a house and a game of that house', async () => {
    expect((await give(owner, 'looks', null, 'no-house')).status).toBe(404)
    expect((await give(owner, 'looks', harbour, elsewhere.id)).status).toBe(404)
    const nobody = `/houses/${house.id}/people/nobody`
    const answer = await games.send(owner, 'PUT', nobody, { may: 'looks', game: null })
    expect(await answer.json()).toMatchObject({ code: 'member_not_found' })
  })

  it('is never a connected app’s', async () => {
    const app = await appFor(studio, friend.id)
    await games.done(await give(owner, 'steers', null))
    expect(await named(app)).toEqual([])
    expect((await games.call(`/${harbour}`, app)).status).toBe(404)
  })

  it('is read back by the owner, house by house', async () => {
    await studio.env.STUDIO_DB.prepare("UPDATE user SET name = ''").run()
    await games.done(await give(owner, 'looks', null))
    await games.done(await give(owner, 'steers', harbour))
    const { items } = await (await games.call('/houses', owner)).json<{ items: House[] }>()
    expect(items.map(({ name }) => name)).toEqual(['Elsewhere', 'Quayside'])
    expect(items[1]?.games.map(({ name }) => name)).toEqual(['Harbour Lights', 'Pier'])
    expect(items[1]?.people.map(({ name, game, may }) => [name, game, may])).toEqual([
      ['friend', null, 'looks'],
      ['friend', harbour, 'steers'],
    ])
  })
})

describe('a game with a cue sheet', () => {
  it('opens it to whoever was given the game, once the owner tied the sheet to its house', async () => {
    const audition = auditionOf(studio)
    const { key, game: sheet } = await audition.add(owner.cookie!)
    await audition.push(key)
    const tie = (method: string, who: Who, at = house.id) =>
      games.send(who, method, `/houses/${at}/sheets/${sheet.id}`)
    const heard = async () =>
      (
        await audition.answerOf<{ items: { may: string }[] }>(
          await audition.call('/games', friend),
          200,
        )
      ).items.map(({ may }) => may)
    await games.done(await give(owner, 'looks', harbour))
    expect(await heard()).toEqual([])

    await games.tellGames(house.key, harbourLights({ sheet: 'harbour-lights' }))
    expect(await heard()).toEqual([])
    await games.done(await tie('PUT', owner, elsewhere.id))
    expect(await heard()).toEqual([])
    for (const who of [friend, await agentOf(studio, owner.cookie!)])
      expect((await tie('PUT', who)).status).toBe(403)
    expect((await tie('PUT', owner, 'no-house')).status).toBe(404)
    await games.done(await tie('PUT', owner))
    expect(await heard()).toEqual(['listens'])
    const { sheets } = await (await games.call('/houses', owner)).json<{ sheets: object[] }>()
    expect(sheets).toEqual([{ id: sheet.id, name: 'Harbour Lights', house: house.id }])
    await games.done(await give(owner, 'steers', null))
    expect(await heard()).toEqual(['chooses'])
    await games.done(await tie('DELETE', owner))
    expect(await heard()).toEqual([])
    await games.done(await tie('PUT', owner))
    await games.done(await withdraw(null))
    await games.done(await withdraw(harbour))
    expect(await heard()).toEqual([])
  })
})

describe('the key of a house', () => {
  it('opens nothing once a new one was made', async () => {
    const made = await games.send(owner, 'POST', `/houses/${elsewhere.id}/key`)
    const { key } = await made.json<{ key: string }>()
    expect((await games.byKey(elsewhere.key, 'POST', '/words/take', {})).status).toBe(401)
    await games.tellGames(key, harbourLights({ id: 'far', name: 'Far away' }))
    expect((await games.send(owner, 'POST', '/houses/none/key')).status).toBe(404)
  })
})
