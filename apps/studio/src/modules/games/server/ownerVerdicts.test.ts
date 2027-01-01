// Rules: docs/specs/011-games/games.md, Who may see and steer: an app reads what the owner in person made of its own game.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OwnerVerdicts } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf, appFor, joinTeam } from '../../audition/server/auditionGame.fixture'
import { gamesOf, harbourLights, pictureName, viewOf } from './houseGames.fixture'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let app: Awaited<ReturnType<typeof appFor>>
let house: { id: string; key: string }
let game: string
let file: string

const sql = (text: string, ...values: readonly string[]) =>
  studio.env.STUDIO_DB.prepare(text)
    .bind(...values)
    .run()

const isToolOf = (slug: string) =>
  sql(
    'UPDATE connectedApp SET manifest = ?',
    JSON.stringify({ entries: [{ id: 'views', label: 'Views', path: '/views', game: slug }] }),
  )

const rate = async (rating: string | null, item = 'ferry', who: object = owner) => {
  const played = { found: [12], hints: 0, missed: 0, wrong: [] }
  const words = 'The lamp looks pasted on'
  const said = { kind: 'verdict', stop: 'photo', of: file, words, played }
  const asked = rating === null ? said : { ...said, rating }
  const path = `/${game}/lines/views/items/${item}/words`
  const answer = await games.done(await games.send(who, 'POST', path, asked), 201)
  return (await answer.json<{ word: { id: string } }>()).word.id
}

const ask = (who: object = app, slug = 'harbour-lights') =>
  games.call(`/verdicts?game=${slug}`, who)

const verdicts = async () =>
  (await (await games.done(await ask(), 200)).json<OwnerVerdicts>()).verdicts.map(
    ({ item, rating }) => `${item}: ${rating}`,
  )

const playable = (id: string, at = '2020-01-02T10:00:00.000Z') => {
  return viewOf(file, {
    id,
    at,
    results: [
      { stop: 'photo', play: { files: [file, file], ratio: 1.333, rings: [[50, 50, 5]], at } },
    ],
  })
}

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  const me = await studio.request('/api/v1/me', owner)
  app = await appFor(studio, (await me.json<{ id: string }>()).id)
  house = await games.addHouse(owner)
  await games.tellGames(house.key, harbourLights())
  await games.done(await games.sendFile(house.key))
  file = await pictureName()
  game = (await games.board(owner)).games[0]!.id
  await games.done(await games.tellItems(house.key, [playable('ferry'), playable('quay')]))
})

beforeEach(async () => {
  await sql('DELETE FROM gameWord')
  await isToolOf('harbour-lights')
})

afterAll(async () => {
  await studio.dispose()
  telemetry.uninstall()
})

describe("the owner's verdicts", () => {
  it('gives the newest rating of each item, and when it was given', async () => {
    await rate('bad')
    const first = '2021-01-02T10:00:00.000Z'
    await sql("UPDATE gameWord SET state = 'plays', saidAt = unixepoch(?) * 1000", first)
    await rate('good')
    await rate('so-so', 'quay')
    expect(await verdicts()).toEqual(['ferry: good', 'quay: so-so'])
    await sql("UPDATE gameWord SET saidAt = unixepoch(?) * 1000 - 1 WHERE rating = 'good'", first)
    const answer = await (await ask()).json<OwnerVerdicts>()
    expect(answer.verdicts).toContainEqual({ item: 'ferry', rating: 'bad', at: first })
  })

  it('leaves out words without a rating, and a verdict that was taken back', async () => {
    await rate(null)
    const taken = await rate('bad', 'quay')
    await games.done(await games.send(owner, 'DELETE', `/${game}/words/${taken}`), 204)
    expect(await verdicts()).toEqual([])
  })

  it('leaves out a rating of what was made anew since, and keeps one of what the line shows no more', async () => {
    await games.done(await games.tellItems(house.key, [playable('pier'), playable('mole')]))
    await rate('bad', 'pier')
    await rate('bad', 'mole')
    const anew = [playable('pier', '2099-01-02T10:00:00.000Z')]
    await games.done(await games.tellItems(house.key, anew, ['mole']))
    expect(await verdicts()).toEqual(['mole: bad'])
  })

  it("leaves out what the owner's agent said, and what anybody else did", async () => {
    await rate('bad', 'ferry', await agentOf(studio, owner.cookie))
    await rate('bad', 'quay')
    const deckhand = await joinTeam(studio, owner.cookie, 'deckhand@studio.test')
    await sql("UPDATE gameWord SET saidBy = ? WHERE item = 'quay'", deckhand.id)
    expect(await verdicts()).toEqual([])
  })

  it('opens to no app without a tool of that game, and to nobody else', async () => {
    await rate('bad')
    await isToolOf('night-market')
    await games.done(await ask(), 404)
    await games.done(await ask(app, 'night-market'), 404)
    await isToolOf('harbour-lights')
    await games.done(await ask(owner), 404)
    await games.done(await ask(app, ''), 404)
    await games.done(await ask({}), 401)
  })

  it('opens none where two houses call a game the same', async () => {
    const other = await games.addHouse(owner, 'Lakeside')
    await games.tellGames(other.key, harbourLights())
    await games.done(await ask(), 404)
    await sql('DELETE FROM houseGame WHERE houseId = ?', other.id)
    expect(await verdicts()).toEqual([])
  })
})
