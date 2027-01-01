// Rules: docs/specs/011-games/games.md, The game's half: what a game tells is kept as it came, all of it or nothing.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { database } from '../../../server/db/database'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startMemoryStudio,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { gamesOf, harbourLights, LINE, pictureName, viewOf } from './houseGames.fixture'
import { Tells } from './tells'

let studio: StudioWorker
let games: ReturnType<typeof gamesOf>
let telemetry: TelemetrySinkHandle
let owner: { cookie: string }
let key: string
let file: string

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startStudioWorker()
  games = gamesOf(studio)
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  key = (await games.addHouse(owner)).key
  file = await pictureName()
  await games.tellGames(key, harbourLights())
})

afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

const missing = async () => {
  const asked = await games.byKey(key, 'POST', '/tell/harbour-lights/files', { files: [file] })
  return (await asked.json<{ missing: string[] }>()).missing
}

describe('a tell', () => {
  it('is refused without the key of a house', async () => {
    expect((await games.byKey('sgk_wrong', 'PUT', '/tell/games', { games: [] })).status).toBe(401)
    expect((await games.byKey('', 'POST', '/words/take', {})).status).toBe(401)
  })

  it('names the pictures that are missing, and is kept once they came', async () => {
    const early = await games.tellItems(key, [viewOf(file)])
    expect(early.status).toBe(409)
    expect(await early.json()).toMatchObject({ code: 'files_missing' })
    const asked = await games.byKey(key, 'POST', '/tell/harbour-lights/files', { files: [file] })
    expect(await asked.json()).toEqual({ missing: [file] })

    await games.done(await games.sendFile(key))
    await games.done(await games.tellItems(key, [viewOf(file)]))
    const { games: shown } = await games.board(owner)
    expect(shown[0]?.lines[0]?.items).toEqual([{ ...viewOf(file), line: 'views', said: [] }])
  })

  it('knows which pictures are missing without a list of the whole bucket', async () => {
    const memory = await startMemoryStudio()
    const there = gamesOf(memory)
    const { key: of } = await there.addHouse({ cookie: await memory.signIn(OWNER_EMAIL) })
    await there.tellGames(of, harbourLights())
    const list = vi.spyOn(memory.env.STUDIO_ASSETS, 'list')

    await there.byKey(of, 'POST', '/tell/harbour-lights/files', { files: [file] })
    await there.done(await there.sendFile(of))
    await there.done(await there.tellItems(of, [viewOf(file)]))

    expect(list).not.toHaveBeenCalled()
  })

  it('refuses bytes under a name that is not theirs', async () => {
    const wrong = `${'0'.repeat(64)}.webp`
    const path = `/tell/harbour-lights/files/${wrong}`
    const sent = await games.call(path, {
      method: 'PUT',
      headers: { authorization: `Bearer ${key}` },
      body: new Uint8Array([1, 2, 3]),
    })
    expect(sent.status).toBe(415)
    const nameless = await games.byKey(key, 'PUT', '/tell/harbour-lights/files/lamp.webp')
    expect(nameless.status).toBe(400)
  })

  it('keeps nothing of an item that does not hold together', async () => {
    const [, changes] = viewOf(file).results
    const lamp = { ...changes!.places![0]!, stands: 'broken' }
    const faulty = viewOf(file, {
      id: 'buoy',
      results: [{ stop: 'nowhere' }, { stop: 'changes', places: [lamp] }],
    })
    const answer = await games.tellItems(key, [viewOf(file, { id: 'crane' }), faulty])
    expect(answer.status).toBe(422)
    expect((await answer.json<{ error: string }>()).error).toBe(
      'buoy: the line has no stop nowhere\nbuoy: lamp has no take broken',
    )
    const names = (await games.board(owner)).games[0]!.lines[0]!.items.map((one) => one.id)
    expect(names).toEqual(['ferry'])
  })

  it('names no line as the studio names its own', async () => {
    const lines = [{ ...LINE, id: 'sound' }]
    const answer = await games.byKey(key, 'PUT', '/tell/games', {
      games: [harbourLights({ lines })],
    })
    expect(answer.status).toBe(400)
  })

  it('is of a game and a line that the house told of', async () => {
    expect((await games.byKey(key, 'PUT', '/tell/elsewhere/items', {})).status).toBe(404)
    const answer = await games.byKey(key, 'PUT', '/tell/harbour-lights/items', {
      line: 'songs',
      items: [],
    })
    expect(answer.status).toBe(422)
  })

  it('shows the newest first, two on the board and all of them page by page on the game', async () => {
    const many = Array.from({ length: 15 }, (_, day) =>
      viewOf(file, {
        id: `view-${String(day).padStart(2, '0')}`,
        at: `2030-02-${String(1 + Math.floor(day / 2)).padStart(2, '0')}T10:00:00.000Z`,
      }),
    )
    await games.done(await games.tellItems(key, many))
    const { games: shown } = await games.board(owner)
    const line = shown[0]!.lines[0]!
    expect([line.items.map((one) => one.id), line.more]).toEqual([['view-14', 'view-12'], true])

    const { id } = shown[0]!
    const lineOf = async (path: string) => (await games.board(owner, path)).games[0]!.lines[0]!
    const idsOf = ({ items }: { items: { id: string }[] }) => items.map((one) => one.id)
    const first = await lineOf(`/${id}`)
    expect([first.items.length, first.more]).toEqual([12, true])
    const all = await lineOf(`/${id}?pages=2`)
    expect([new Set(idsOf(all)).size, all.more]).toEqual([16, false])
    expect(await lineOf(`/${id}?pages=none`)).toEqual(first)

    expect(idsOf(first)).not.toContain('ferry')
    expect(idsOf(await lineOf(`/${id}?line=views&item=ferry`))).toContain('ferry')
    const held = await lineOf(`?game=${id}&line=views&item=ferry`)
    expect(idsOf(held)).toEqual(['view-14', 'view-12', 'ferry'])

    await games.done(
      await games.tellItems(
        key,
        [],
        many.map((one) => one.id),
      ),
    )
    expect((await lineOf('')).items).toHaveLength(1)
  })

  it('leaves out an item that no longer reads, and says so in the log', async () => {
    const db = studio.env.STUDIO_DB
    await db
      .prepare(
        `INSERT INTO gameItem (gameId, line, item, told, at)
         SELECT id, 'views', 'torn', '{"id":"torn"}', 9999999999999 FROM houseGame`,
      )
      .run()
    expect((await games.board(owner)).games[0]!.lines[0]!.items.map((one) => one.id)).toEqual([
      'ferry',
    ])
    telemetry.expectTelemetry({ message: 'a stored item does not read' })
    await db.prepare(`DELETE FROM gameItem WHERE item = 'torn'`).run()
  })

  it('clears a picture that no item names any more, a day after it came', async () => {
    const db = database(studio.env.STUDIO_DB)
    const bucket = studio.env.STUDIO_ASSETS
    const tomorrow = new Date(Date.now() + 25 * 3_600_000)
    expect(await Tells.clearFiles(db, bucket, tomorrow)).toBe(0)
    await games.done(await games.tellItems(key, [], ['ferry']))
    expect(await Tells.clearFiles(db, bucket, new Date())).toBe(0)
    expect(await Tells.clearFiles(db, bucket, tomorrow)).toBe(1)
    expect(await Tells.clearFiles(db, bucket, tomorrow)).toBe(0)
    expect(await missing()).toEqual([file])
  })

  it('asks anew for a picture that the bucket lost, from the next clearing on', async () => {
    const db = database(studio.env.STUDIO_DB)
    const bucket = studio.env.STUDIO_ASSETS
    await games.done(await games.sendFile(key))
    await games.done(await games.tellItems(key, [viewOf(file)]))
    for (const { key: lost } of (await bucket.list()).objects) await bucket.delete(lost)

    expect(await Tells.clearFiles(db, bucket, new Date())).toBe(0)
    telemetry.expectTelemetry({ message: 'the bucket lost pictures of a game' })
    expect(await missing()).toEqual([file])
  })
})
