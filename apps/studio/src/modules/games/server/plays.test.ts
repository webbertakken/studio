// Rules: docs/specs/011-games/games.md, What a person can play: found, judged, learned from, and the next one follows.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Feedback, Item, NewWord, TakenWord, Word } from '../../../shared/games/gamesApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { gamesOf, harbourLights, LINE, pictureName, viewOf } from './houseGames.fixture'
import { countPlays, playAfter } from './plays'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let house: { id: string; key: string }
let game: string
let file: string

const NINE = '2030-01-02T09:00:00.000Z'
const TEN = '2030-01-02T10:00:00.000Z'
const PAST = '2020-01-02T10:00:00.000Z'

/** A view whose photo can be played beside what it became. */
const playable = (id: string, at: string, heard?: string) =>
  viewOf(file, {
    id,
    at,
    results: [
      {
        stop: 'photo',
        play: { files: [file, file], ratio: 1.333, rings: [[50, 50, 5]], at },
        ...(heard !== undefined && { heard: { words: 'Yes', at: heard } }),
      },
    ],
  })

const verdict = (change: object = {}) => ({
  kind: 'verdict',
  stop: 'photo',
  of: file,
  rating: 'so-so',
  words: 'The lamp looks pasted on',
  played: { found: [12], hints: 1, missed: 2, wrong: [[1, 40, 60]] },
  ...change,
})

const say = (word: unknown, item = 'ferry') =>
  games.send(owner, 'POST', `/${game}/lines/views/items/${item}/words`, word)

const next = async (after?: string) => {
  const query = after === undefined ? '' : `?after=${after}`
  const answer = await games.done(await games.call(`/${game}/lines/views/next${query}`, owner), 200)
  return (await answer.json<{ item: Item | null }>()).item
}

const take = async () => {
  const asked = { by: 'Lane 1', seconds: 60, games: ['harbour-lights'] }
  const answer = await games.done(await games.byKey(house.key, 'POST', '/words/take', asked), 200)
  return (await answer.json<{ word: TakenWord | null }>()).word
}

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  house = await games.addHouse(owner)
  await games.tellGames(house.key, harbourLights())
  await games.done(await games.sendFile(house.key))
  file = await pictureName()
  game = (await games.board(owner)).games[0]!.id
})

beforeEach(async () => {
  await studio.env.STUDIO_DB.prepare('DELETE FROM gameWord').run()
  const told = [playable('ferry', PAST), viewOf(file, { id: 'crane' })]
  await games.done(await games.tellItems(house.key, told, ['quay', 'mole']))
})

afterAll(async () => {
  await studio.dispose()
  telemetry.uninstall()
})

describe('a verdict', () => {
  it('reaches the game with its rating, its words and how the play went', async () => {
    await games.done(await say(verdict()), 201)
    expect(await take()).toMatchObject({
      kind: 'verdict',
      item: 'ferry',
      rating: 'so-so',
      words: 'The lamp looks pasted on',
      played: { found: [12], hints: 1, missed: 2, wrong: [[1, 40, 60]] },
    })
  })

  it('may be a rating, words or a place that looked wrong, and never nothing', async () => {
    const quiet = { found: [null], hints: 0, missed: 0, wrong: [] }
    const none = { rating: undefined, words: undefined, played: quiet }
    await games.done(await say(verdict({ ...none, rating: 'bad' })), 201)
    await games.done(await say(verdict({ ...none, words: 'Too dark' })), 201)
    await games.done(await say(verdict({ ...none, played: { ...quiet, wrong: [[0, 1, 1]] } })), 201)
    await games.done(await say(verdict(none)), 400)
  })

  it('stands in the stead of an open one by the same person', async () => {
    await games.done(await say(verdict()), 201)
    await games.done(await say(verdict({ rating: 'good' })), 201)
    const [ferry] = (await games.board(owner)).games[0]!.lines[0]!.items.filter(
      ({ id }) => id === 'ferry',
    )
    expect(ferry!.said.map(({ rating }) => rating)).toEqual(['good'])
  })

  it('counts for nothing once the pictures were made anew, or where nothing is played', async () => {
    await games.done(await say(verdict({ of: `${'0'.repeat(64)}.webp` })), 409)
    await games.done(await say(verdict(), 'crane'), 404)
  })
})

describe('what there is to play next', () => {
  it('goes on through the older ones and comes round, past what was judged', () => {
    const one = (item: string, at: string, judgedAt: number | null = null) => ({
      item,
      at,
      judgedAt,
      rating: null,
    })
    const all = [one('old', NINE), one('new', TEN), one('judged', TEN, Date.parse(TEN))]
    expect(playAfter(all, null)).toBe('new')
    expect(playAfter(all, 'new')).toBe('old')
    expect(playAfter(all, 'old')).toBe('new')
    expect(playAfter([one('new', TEN)], 'new')).toBe(null)
    expect(playAfter([one('remade', TEN, Date.parse(NINE))], null)).toBe('remade')
  })

  it('leaves out what the reader judged here, or before the studio heard them', async () => {
    const told = [playable('quay', PAST), playable('mole', PAST, NINE)]
    await games.done(await games.tellItems(house.key, told))
    expect((await next('ferry'))?.id).toBe('quay')
    await games.done(await say(verdict(), 'quay'), 201)
    expect((await next())?.id).toBe('ferry')
    expect(await next('ferry')).toBe(null)
  })
})

describe('the counts of what can be played', () => {
  it('tell what is ready from what was judged as it stands, and how it was rated', () => {
    const one = (judgedAt: string | null, rating: 'good' | 'bad' | null = null) => ({
      item: 'one',
      at: TEN,
      judgedAt: judgedAt === null ? null : Date.parse(judgedAt),
      rating,
    })
    const all = [one(null), one(NINE, 'bad'), one(TEN, 'good'), one(TEN, 'good'), one(TEN)]
    expect(countPlays(all)).toEqual({
      ready: 2,
      judged: 3,
      rated: { good: 2, 'so-so': 0, bad: 0 },
    })
  })

  it('stand on the line behind the part that can be played, for who reads it', async () => {
    const funnel = [
      { id: 'seen', name: 'Looked at', count: 1200 },
      { id: 'passed', name: 'Passed', count: 2, plays: true },
    ]
    const read = async () => (await games.board(owner)).games[0]!.lines[0]
    expect(await read()).toMatchObject({ plays: null })
    await games.tellGames(house.key, harbourLights({ lines: [{ ...LINE, funnel }] }))
    await games.done(await games.tellItems(house.key, [playable('mole', PAST, NINE)]))
    await games.done(await say(verdict()), 201)
    await games.done(await say(verdict({ rating: 'bad' })), 201)
    expect(await read()).toMatchObject({
      funnel,
      plays: { ready: 0, judged: 2, rated: { good: 0, 'so-so': 0, bad: 1 } },
    })
    await games.tellGames(house.key, harbourLights())
  })
})

describe('the pending feedback', () => {
  const read = async (who: { cookie?: string; headers?: HeadersInit }) =>
    (await games.done(await games.call('/feedback', who), 200)).json<Feedback>()
  const byKey = (key: string) => ({ headers: { authorization: `Bearer ${key}` } })
  const WISH = { kind: 'wish', words: 'Warmer light', reach: 'item' } satisfies NewWord

  it('lists what nobody answered yet, house by house, for a person and for the house', async () => {
    await studio.env.STUDIO_DB.prepare("UPDATE user SET name = ''").run()
    await games.done(await say(WISH), 201)
    await games.done(await say(verdict()), 201)
    const { houses } = await read(owner)
    expect(houses.map(({ name }) => name)).toEqual(['Quayside'])
    expect(houses[0]!.words).toMatchObject([
      {
        words: 'Warmer light',
        by: 'owner',
        item: 'ferry',
        itemName: 'The ferry at the quay',
        mine: true,
      },
      { rating: 'so-so', game: { slug: 'harbour-lights', id: game }, played: { hints: 1 } },
    ])
    expect((await read(byKey(house.key))).houses[0]!.words).toHaveLength(2)
  })

  it('holds a word that an agent has, and lets go of it once it was answered', async () => {
    const { word } = await (await games.done(await say(WISH), 201)).json<{ word: Word }>()
    const held = await take()
    expect((await read(owner)).houses[0]!.words[0]).toMatchObject({ id: word.id, heldBy: 'Lane 1' })
    const ended = { lease: held!.lease, plays: true, says: 'Done' }
    await games.done(await games.byKey(house.key, 'POST', `/words/${word.id}/end`, ended))
    expect((await read(owner)).houses).toEqual([])
  })

  it('is of the houses that the reader may see, and of no other', async () => {
    await games.done(await say(WISH), 201)
    const other = await games.addHouse(owner, 'Other quay')
    expect((await read(byKey(other.key))).houses).toEqual([])
    await games.done(await games.call('/feedback', byKey('sgk_wrong')), 401)
    await games.done(await games.call('/feedback'), 401)
  })
})
