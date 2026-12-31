// Rules: docs/specs/011-games/games.md, What follows from a word: held by one keeper at a time, never lost, and never
// carried out once it was taken back.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { database } from '../../../server/db/database'
import type { NewWord, TakenWord, Word } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { agentOf } from '../../audition/server/auditionGame.fixture'
import { gamesOf, harbourLights, pictureName, viewOf } from './houseGames.fixture'
import { Words } from './words'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let house: { id: string; key: string }
let game: string

const OUT = { kind: 'choice', stop: 'changes', place: 'lamp', take: 'out' } satisfies NewWord
const WISH = {
  kind: 'wish',
  stop: 'changes',
  words: 'Warmer light',
  reach: 'item',
} satisfies NewWord

const say = (word: unknown, item = 'ferry', who: object = owner) =>
  games.send(who, 'POST', `/${game}/lines/views/items/${item}/words`, word)

const said = async (word: unknown, item?: string, who?: object) =>
  (await (await games.done(await say(word, item, who), 201)).json<{ word: Word }>()).word

const take = async (key = house.key, slugs = ['harbour-lights']) =>
  (
    await (
      await games.done(
        await games.byKey(key, 'POST', '/words/take', { by: 'Lane 1', seconds: 60, games: slugs }),
        200,
      )
    ).json<{ word: TakenWord | null }>()
  ).word

const words = async (item = 'ferry') =>
  (await games.board(owner)).games[0]!.lines[0]!.items.find((one) => one.id === item)!.said

type Held = Pick<TakenWord, 'id' | 'lease'>

const end = ({ id, lease }: Held, plays: boolean, says: string, key = house.key) =>
  games.byKey(key, 'POST', `/words/${id}/end`, { lease, plays, says })

const hold = ({ id, lease }: Held, by = 'Lane 1', says = 'Two fresh eyes look') =>
  games.byKey(house.key, 'PUT', `/words/${id}`, { lease, by, seconds: 600, says })

/** The word that is taken so many seconds from now. */
const takeIn = (seconds: number, by = 'Lane 2') =>
  Words.take(
    database(studio.env.STUDIO_DB),
    house.id,
    { by, seconds: 60, games: ['harbour-lights'] },
    new Date(Date.now() + seconds * 1000),
  )

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  house = await games.addHouse(owner)
  await games.tellGames(house.key, harbourLights())
  await games.done(await games.sendFile(house.key))
  const file = await pictureName()
  await games.done(await games.tellItems(house.key, [viewOf(file), viewOf(file, { id: 'crane' })]))
  game = (await games.board(owner)).games[0]!.id
})

beforeEach(() => studio.env.STUDIO_DB.prepare('DELETE FROM gameWord').run())

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('a word', () => {
  it('goes from said to taken to playing, and the item says each', async () => {
    const { id } = await said(OUT)
    expect(await words()).toMatchObject([
      { id, state: 'said', words: 'The lamp is out', mine: true, byAgent: false },
    ])
    const taken = await take()
    expect(taken).toMatchObject({
      id,
      game: 'harbour-lights',
      line: 'views',
      item: 'ferry',
      place: 'lamp',
      take: 'out',
    })
    await games.done(await hold(taken!))
    expect(await words()).toMatchObject([
      { state: 'taken', heldBy: 'Lane 1', says: 'Two fresh eyes look' },
    ])
    await games.done(await end(taken!, true, 'On the page'))
    expect(await words()).toMatchObject([{ state: 'plays', says: 'On the page' }])
    expect(await take()).toBeNull()
  })

  it('is said by a person’s name, and by the name in their address while they gave none', async () => {
    const isCalled = (name: string) =>
      studio.env.STUDIO_DB.prepare('UPDATE user SET name = ? WHERE email = ?')
        .bind(name, OWNER_EMAIL)
        .run()
    await isCalled('')
    expect((await said(WISH)).by).toBe('owner')
    expect((await words()).map(({ by }) => by)).toEqual(['owner'])
    expect((await take())?.by).toBe('owner')
    await isCalled('Ada')
    expect((await words()).map(({ by }) => by)).toEqual(['Ada'])
    await isCalled('')
  })

  it('is refused with a reason when the game cannot do it', async () => {
    await said(WISH)
    await games.done(await end((await take())!, false, 'The photo is too dark for it'))
    expect(await words()).toMatchObject([
      { state: 'refused', says: 'The photo is too dark for it', words: 'Warmer light' },
    ])
  })

  it('may only choose a take that lies there, can stand there and does not yet', async () => {
    const tried = async (word: object) => (await say({ ...OUT, ...word })).status
    expect(await tried({ take: 'broken' })).toBe(404)
    expect(await tried({ place: 'mast' })).toBe(404)
    expect(await tried({ take: 'lit' })).toBe(409)
    const refused = await say({ ...OUT, take: 'gone' })
    expect(await refused.json()).toMatchObject({ error: 'The rope would hang on nothing' })
    expect((await say(OUT, 'nowhere')).status).toBe(404)
  })

  it('stands in the stead of an earlier choice at its place, and beside a wish', async () => {
    await said(WISH)
    await said(OUT)
    await said(OUT)
    expect((await words()).map(({ kind }) => kind)).toEqual(['wish', 'choice'])
  })

  it('is held by one keeper, the oldest first, and a choice has its item to itself', async () => {
    const wish = await said(WISH)
    const choice = await said(OUT)
    await said(WISH)
    const crane = await said(WISH, 'crane')
    expect((await take())?.id).toBe(wish.id)
    expect((await take())?.id).toBe(choice.id)
    expect((await take())?.id).toBe(crane.id)
    expect(await take()).toBeNull()
  })

  it('is nobody’s once its keeper went quiet, and another’s from then on', async () => {
    const { id } = await said(OUT)
    const first = (await take())!
    const db = studio.env.STUDIO_DB
    await db.prepare('UPDATE gameWord SET heldUntil = 1000').run()
    expect(await words()).toMatchObject([{ state: 'said', heldBy: null }])

    const second = (await takeIn(0))!
    expect(second.id).toBe(id)
    expect([(await hold(first)).status, (await end(first, false, 'Too dark')).status]).toEqual([
      410, 410,
    ])
    expect(await words()).toMatchObject([{ state: 'taken', heldBy: 'Lane 2' }])
    await games.done(await end(second, true, 'On the page'))
  })

  it('waits while the keeper of the choice it replaced has not heard so', async () => {
    await said(OUT)
    const replaced = (await take())!
    const { id } = await said(OUT)
    expect(await take()).toBeNull()
    expect((await takeIn(61))?.id).toBe(id)
    await studio.env.STUDIO_DB.prepare(`UPDATE gameWord SET state = 'said' WHERE id = ?`)
      .bind(id)
      .run()

    expect(await take()).toBeNull()
    expect((await hold(replaced)).status).toBe(410)
    expect((await take())?.id).toBe(id)
  })

  it('is not carried out once it was taken back', async () => {
    const { id } = await said(OUT)
    const taken = (await take())!
    await games.done(await games.send(owner, 'DELETE', `/${game}/words/${id}`))
    expect(await words()).toEqual([])
    expect([(await hold(taken)).status, (await end(taken, true, 'On the page')).status]).toEqual([
      410, 410,
    ])
    expect((await games.send(owner, 'DELETE', `/${game}/words/${id}`)).status).toBe(409)
  })

  it('is read and taken however many games and lines there are', async () => {
    const { id } = await said(OUT)
    const many = Array.from({ length: 99 }, (_, n) => `game-${n}`)
    const items = many.map((one) => ({ gameId: one, line: one, item: 'ferry' }))
    const at = { gameId: game, line: 'views', item: 'ferry' }
    const db = database(studio.env.STUDIO_DB)
    expect((await Words.of(db, 'nobody', [...items, at]))(at).map((one) => one.id)).toEqual([id])
    expect((await take(house.key, [...many, 'harbour-lights']))?.id).toBe(id)
  })

  it('is looked for among the open ones alone, however many were answered', async () => {
    const db = studio.env.STUDIO_DB
    const asked: string[] = []
    const heard = new Proxy(db, {
      get: (binding, name): unknown =>
        name === 'prepare'
          ? (query: string) => {
              asked.push(query)
              return binding.prepare(query)
            }
          : Reflect.get(binding, name),
    })
    const lease = { by: 'Lane 1', seconds: 60, games: ['harbour-lights'] }
    await Words.take(database(heard), house.id, lease, new Date())
    const query = asked[0]!
    const { results } = await db
      .prepare(`EXPLAIN QUERY PLAN ${query}`)
      .bind(...Array.from(query.matchAll(/\?/g), () => 1))
      .all<{ detail: string }>()
    const plan = results.map(({ detail }) => detail).join('\n')
    expect(plan).toContain('gameWord_open_idx')
    expect(plan).not.toMatch(/SCAN (gameWord|held|houseGame)/)
  })

  it('is heard by its own house alone, for the games that were asked for', async () => {
    await said(OUT)
    const other = await games.addHouse(owner, 'Another')
    await games.tellGames(other.key, harbourLights())
    expect(await take(other.key)).toBeNull()
    expect(await take(house.key, ['another-game'])).toBeNull()
    const taken = (await take())!
    expect((await end(taken, true, 'Mine', other.key)).status).toBe(410)
    await studio.env.STUDIO_DB.prepare('DELETE FROM houseGame WHERE houseId = ?')
      .bind(other.id)
      .run()
  })

  it('says whether the person or their agent spoke', async () => {
    await said(WISH, 'ferry', await agentOf(studio, owner.cookie))
    expect(await words()).toMatchObject([{ byAgent: true, mine: true }])
  })
})
