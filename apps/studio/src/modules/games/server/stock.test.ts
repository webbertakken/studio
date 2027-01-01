// Rules: docs/specs/011-games/games.md, The stock and the bell: a game reads what stands, and hears that it changed.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '../../../server/db/database'
import type { Parcels, Stock } from '../../../shared/games/gamesApi'
import { sha256Hex } from '../../../shared/kernel'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { signatureHolds } from '../../apps/server/appSignature'
import { gamesOf, harbourLights, pictureName, viewOf } from './houseGames.fixture'
import { Tells } from './tells'

const BELL = 'https://harbour.example/ring'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let key: string
let file: string
let game: string

const rung = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  key = (await games.addHouse(owner)).key
  file = await pictureName()
  await games.tellGames(key, harbourLights())
  await games.done(await games.sendFile(key))
  game = (await games.board(owner)).games[0]!.id
})

beforeEach(async () => {
  for (const table of ['gameWord', 'gameParcel', 'gameItem'])
    await studio.env.STUDIO_DB.prepare(`DELETE FROM ${table}`).run()
  rung.mockClear()
  vi.stubGlobal('fetch', rung)
  await games.done(await games.byKey(key, 'PUT', '/tell/bell', { url: BELL }))
})

afterEach(() => vi.unstubAllGlobals())

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

/** A view that can be played since `since`, with a parcel for its game unless `data` is null. */
const view = (id: string, data: unknown = { lamp: 'lit' }, since = '2020-01-02T10:00:00.000Z') => ({
  ...viewOf(file, {
    id,
    at: since,
    results: [
      {
        stop: 'photo',
        play: { files: [file, file], ratio: 1.333, rings: [[50, 50, 5]], at: since },
      },
    ],
  }),
  ...(data === null ? {} : { parcel: { files: [file], data } }),
})

const tell = async (...items: readonly object[]) =>
  games.done(await games.byKey(key, 'PUT', '/tell/harbour-lights/items', { line: 'views', items }))

const ask = (headers: Record<string, string> = {}) =>
  games.call('/stock/harbour-lights/views', {
    headers: { authorization: `Bearer ${key}`, ...headers },
  })

const stock = async () => (await games.done(await ask(), 200)).json<Stock>()

const parcelsOf = async (...items: readonly string[]) => {
  const asked = await games.byKey(key, 'POST', '/stock/harbour-lights/views/parcels', { items })
  return (await (await games.done(asked, 200)).json<Parcels>()).parcels
}

const rate = async (rating: string, item = 'ferry', who: { cookie: string } = owner) => {
  const played = { found: [12], hints: 0, missed: 0, wrong: [] }
  const said = { kind: 'verdict', stop: 'photo', of: file, rating, played }
  const path = `/${game}/lines/views/items/${item}/words`
  const answer = await games.done(await games.send(who, 'POST', path, said), 201)
  return (await answer.json<{ word: { id: string } }>()).word.id
}

describe('the stock of a line', () => {
  it('holds every item that has a parcel, with its mark, and no other', async () => {
    await tell(view('quay'), view('ferry'), view('crane', null))
    const { items, revision } = await stock()
    const mark = items[0]?.mark
    expect(mark).toMatch(/^[0-9a-f]{64}$/)
    expect(items).toEqual([
      { item: 'ferry', mark, word: null, answer: null },
      { item: 'quay', mark, word: null, answer: null },
    ])
    expect(revision).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keeps the parcel to itself: the page shows nothing of it', async () => {
    await tell(view('ferry', { secret: 'the tide table' }))
    expect(JSON.stringify(await games.board(owner))).not.toContain('tide table')
  })

  it('answers 304 to whoever has it as it stands', async () => {
    await tell(view('ferry'))
    const tag = (await ask()).headers.get('etag')!
    expect((await ask({ 'if-none-match': tag })).status).toBe(304)
    expect((await ask({ 'if-none-match': `W/${tag}` })).status).toBe(304)
    await tell(view('ferry', { lamp: 'out' }))
    expect((await ask({ 'if-none-match': tag })).status).toBe(200)
  })

  it('loses an item that goes, and one that is told without a parcel', async () => {
    await tell(view('ferry'), view('quay'), view('crane'))
    await games.done(await games.tellItems(key, [], ['ferry']))
    await tell(view('quay', null))
    expect((await stock()).items.map((one) => one.item)).toEqual(['crane'])
  })

  it('says how the owner rated an item as it stands, until it is made anew', async () => {
    await tell(view('ferry'), view('quay'))
    await rate('so-so')
    await rate('bad')
    const [ferry, quay] = (await stock()).items
    expect(ferry?.word?.rating).toBe('bad')
    expect(quay?.word).toBeNull()
    await tell(view('ferry', { lamp: 'lit' }, '2100-01-02T10:00:00.000Z'))
    expect((await stock()).items[0]?.word).toBeNull()
  })

  it('reads no item as it was told and no parcel, which are large', async () => {
    const db = studio.env.STUDIO_DB
    await tell(view('ferry'))
    const prepared = vi.spyOn(db, 'prepare')
    await stock()
    const asked = prepared.mock.calls.map(([sql]) => sql)
    prepared.mockRestore()
    const plans = await Promise.all(
      asked.map((sql) =>
        db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind(...(sql.match(/\?/g) ?? []).map(() => ''))
          .all<{ detail: string }>(),
      ),
    )
    const reads = plans.flatMap(({ results }) => results.map(({ detail }) => detail))
    const ofLarge = reads.filter((detail) => /gameItem|gameParcel/.test(detail))
    expect(ofLarge).toHaveLength(2)
    for (const detail of ofLarge) expect(detail).toContain('USING COVERING INDEX')
  })

  it('is read with the key of its house alone', async () => {
    await tell(view('ferry'))
    expect((await games.call('/stock/harbour-lights/views', owner)).status).toBe(401)
    const other = (await games.addHouse(owner, 'Another')).key
    expect((await games.byKey(other, 'GET', '/stock/harbour-lights/views')).status).toBe(404)
    expect((await games.byKey(key, 'GET', '/stock/harbour-lights/nowhere')).status).toBe(404)
  })
})

describe('a parcel', () => {
  it('is handed on as it came, with its files; one that is no more is left out', async () => {
    const data = { title: 'The ferry', lamps: [{ x: 4, lit: true }], note: null }
    await tell(view('ferry', data))
    const [{ mark } = { mark: '' }] = (await stock()).items
    expect(await parcelsOf('ferry', 'gone')).toEqual([
      { item: 'ferry', mark, parcel: { files: [file], data } },
    ])
    const sent = await games.byKey(key, 'GET', `/stock/harbour-lights/files/${file}`)
    expect(`${await sha256Hex(await sent.arrayBuffer())}.webp`).toBe(file)
    const unknown = `/stock/harbour-lights/files/${'0'.repeat(64)}.webp`
    expect((await games.byKey(key, 'GET', unknown)).status).toBe(404)
  })

  it('is refused while its files are not there, and when it is too large', async () => {
    const lost = `${'1'.repeat(64)}.webp`
    const early = { ...view('ferry'), parcel: { files: [lost], data: {} } }
    const body = (item: object) => ({ line: 'views', items: [item] })
    const path = '/tell/harbour-lights/items'
    expect((await games.byKey(key, 'PUT', path, body(early))).status).toBe(409)
    const large = view('ferry', { tides: 'é'.repeat(8200) })
    expect((await games.byKey(key, 'PUT', path, body(large))).status).toBe(400)
    expect((await stock()).items).toEqual([])
  })

  it('keeps its files from the daily clearing', async () => {
    const withoutPictures = { ...view('ferry'), results: [] }
    await tell(withoutPictures)
    const [db, bucket] = [database(studio.env.STUDIO_DB), studio.env.STUDIO_ASSETS]
    const tomorrow = new Date(Date.now() + 25 * 3_600_000)
    expect(await Tells.clearFiles(db, bucket, tomorrow)).toBe(0)
  })
})

describe('the bell', () => {
  it('rings once for a tell that changes the stock, signed for its house', async () => {
    await tell(view('ferry'), view('quay'))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(1))
    const [url, init] = rung.mock.calls[0]!
    expect(url).toBe(BELL)
    const body = await new Response(init?.body).text()
    expect(JSON.parse(body)).toEqual({ games: ['harbour-lights'] })
    const signature = new Headers(init?.headers).get('studio-signature')!
    expect(await signatureHolds(await sha256Hex(key), signature, body, new Date())).toBe(true)
  })

  it('stays silent while the stock stays as it is', async () => {
    await tell(view('ferry'))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(1))
    await tell(view('ferry'), view('crane', null))
    await games.tellGames(key, harbourLights({ agents: 3 }))
    await tell(view('ferry', { lamp: 'out' }))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(2))
  })

  it('rings for an item that goes, and for a word of the owner said and taken back', async () => {
    await tell(view('ferry'), view('quay'))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(1))
    await games.done(await games.tellItems(key, [], ['quay']))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(2))
    const word = await rate('bad')
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(3))
    await games.done(await games.send(owner, 'DELETE', `/${game}/words/${word}`))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(4))
  })

  it('stays silent for a house that took it off', async () => {
    await games.done(await games.byKey(key, 'PUT', '/tell/bell', { url: null }))
    await tell(view('ferry'))
    await games.done(await games.byKey(key, 'PUT', '/tell/bell', { url: BELL }))
    await tell(view('quay'))
    await vi.waitFor(() => expect(rung).toHaveBeenCalledTimes(1))
  })

  it('hangs at an https address alone', async () => {
    for (const url of ['http://harbour.example/ring', 'harbour', 'https://me:word@harbour.example'])
      expect((await games.byKey(key, 'PUT', '/tell/bell', { url })).status).toBe(400)
  })

  it('holds up nothing when nobody answers it, and says so in the log', async () => {
    rung.mockRejectedValueOnce(new Error('nobody home'))
    await tell(view('ferry'))
    await vi.waitFor(() => telemetry.expectTelemetry({ message: 'a bell was not heard' }))
    telemetry.clear()
    rung.mockResolvedValueOnce(new Response(null, { status: 500 }))
    await tell(view('quay'))
    await vi.waitFor(() => telemetry.expectTelemetry({ message: 'a bell was not heard' }))
  })
})
