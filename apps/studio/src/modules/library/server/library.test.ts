// Rules: information-architecture.md (Library): every finished asset of the team, with its maker, newest first,
// found by kind and words, in pages; its file and the picture that shows it are served by its id.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { webpOf } from '../../../server/test/mediaBytes'
import type { LibraryItem, LibraryPage } from '../../../shared/library'
import type { LibraryBurstPage } from '../../../shared/libraryBursts'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { hashToken } from '../../generation/server/workerAuth'

const ITEMS = '/api/v1/library/items'
const BURSTS = '/api/v1/library/bursts'
const MAKER_EMAIL = 'maker@studio.test'
const MIGRATION = '../../../../migrations/0020_result_ext_backfill.sql'

let worker: StudioWorker
let cookie: string
let owner: string
let maker: string

const run = (sql: string, ...values: unknown[]) =>
  worker.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const put = (key: string, body: string, contentType: string) =>
  worker.env.STUDIO_ASSETS.put(key, body, { httpMetadata: { contentType } })

const uidOf = async (email: string): Promise<string> => {
  const row = await worker.env.STUDIO_DB.prepare('SELECT id FROM user WHERE email = ?')
    .bind(email)
    .first<{ id: string }>()
  if (!row) throw new Error(`no user ${email}`)
  return row.id
}

const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`

const picture = async (
  id: string,
  uid: string,
  minute: number,
  extra: Partial<Record<string, string>> = {},
) => {
  await run(
    `INSERT INTO studioPlaygroundImages (id, uid, origin, prompt, modelId, route, runId, status, assetKey, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    uid,
    extra.origin ?? 'generate',
    extra.prompt ?? `a picture ${id}`,
    extra.model ?? 'z-image-turbo',
    extra.route ?? 'local',
    extra.runId ?? null,
    extra.status ?? 'done',
    extra.status === 'failed' ? null : `__prototype__/image/${id}`,
    at(minute),
  )
  if (extra.status !== 'failed')
    await put(`__prototype__/image/${id}/latest.webp`, `webp ${id}`, 'image/webp')
}

const job = (
  gameId: string,
  id: string,
  kind: string,
  minute: number,
  resultExt: string | null,
  status = 'done',
) =>
  run(
    `INSERT INTO graphicsJobs (id, gameId, kind, status, prompt, model, resultExt, completedAt, updatedAt, lastWorkerId)
     VALUES (?, ?, ?, ?, ?, 'z-image-turbo', ?, ?, ?, 'worker-1')`,
    id,
    gameId,
    kind,
    status,
    `a run ${id}`,
    resultExt,
    at(minute),
    at(minute),
  )

/** The start of a PNG that says it is `width` by `height`: as much as a header is read for. */
const pngOf = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)
  bytes[24] = 8
  bytes[25] = 6
  return bytes
}

const page = async (query = ''): Promise<LibraryPage> => {
  const response = await worker.request(`${ITEMS}${query}`, { cookie })
  expect(response.status).toBe(200)
  return response.json<LibraryPage>()
}

const ids = (items: ReadonlyArray<LibraryItem>) => items.map((item) => item.id)

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
  owner = await uidOf(OWNER_EMAIL)
  // A member without a name goes by their e-mail’s name.
  await run(`UPDATE user SET name = '' WHERE id = ?`, owner)
  await run(
    `INSERT INTO user (id, name, email, emailVerified, role, createdAt, updatedAt) VALUES ('maker-1', 'Jay', ?, 1, 'member', 0, 0)`,
    MAKER_EMAIL,
  )
  maker = await uidOf(MAKER_EMAIL)

  // Make: a local picture with its run, a hosted one, a failed one.
  await job('__prototype__', 'run-a', 'image', 1, null)
  await picture('pic-a', owner, 1, { runId: 'run-a', prompt: 'A harbour in fog' })
  await picture('pic-b', maker, 2, {
    route: 'hosted',
    model: 'gemini-nano-banana-3',
    prompt: 'A red fox',
  })
  await picture('pic-failed', owner, 3, { status: 'failed' })
  // What a member puts in is theirs alone: an upload is no work of theirs, nor the team’s to see.
  await picture('pic-upload', maker, 3, { origin: 'upload', prompt: 'my own photograph' })
  // Make: a drawing and a 3D model made from a picture.
  await run(
    `INSERT INTO studioPlaygroundSvgs (id, uid, modelId, temperature, status, pictureKey, assetKey, createdAt)
     VALUES ('svg-a', ?, 'vtracer', 0.5, 'done', 'x', '__prototype__/svg/svg-a', ?)`,
    maker,
    at(4),
  )
  await put('__prototype__/svg/svg-a/latest.svg', '<svg/>', 'application/octet-stream')
  await run(
    `INSERT INTO studioPlaygroundMeshes (id, uid, modelId, status, pictureKey, assetKey, seed, createdAt)
     VALUES ('mesh-a', ?, 'trellis2-ultrashape', 'done', '__prototype__/run-inputs/mesh-a-picture', '__prototype__/mesh/mesh-a', 1, ?)`,
    owner,
    at(5),
  )
  await put('__prototype__/mesh/mesh-a/latest.glb', 'glb', 'model/gltf-binary')
  await put('__prototype__/run-inputs/mesh-a-picture', 'png of the mesh', 'image/png')
  // Songs and sounds, with a cover drawn for the song.
  await run(
    `INSERT INTO studioMusicJobs (id, game, prompt, title, status, assetKey, coverKey, createdBy, createdAt, updatedAt)
     VALUES ('song-a', '__prototype__', 'slow piano', 'Harbour Lights', 'done', '__prototype__/music/song-a/v1.mp3',
             '__prototype__/image/cover-a', ?, ?, ?)`,
    owner,
    at(6),
    at(6),
  )
  await put('__prototype__/music/song-a/v1.mp3', 'mp3', 'audio/mpeg')
  await put('__prototype__/image/cover-a/latest.webp', 'cover', 'image/webp')
  await run(
    `INSERT INTO studioSfxJobs (id, game, prompt, status, assetKey, createdBy, createdAt, updatedAt)
     VALUES ('sound-a', '__prototype__', 'a bell', 'done', '__prototype__/sfx/sound-a/v1.mp3', ?,
             '2026-12-20 10:07:00', '2026-12-20 10:07:00')`,
    maker,
  )
  await put('__prototype__/sfx/sound-a/v1.mp3', 'bell', 'audio/mpeg')
  // Brainstorm: a picture is private to its maker (brainstorming.md), never the team’s.
  for (const [id, ext, minute] of [['idea-a', 'webp', 8]] as const) {
    await job('brainstorm', id, 'image', minute, ext)
    await run(
      `INSERT INTO brainstormPictures (id, brainstormId, uid, queryId, slot, position, direction, prompt, fullPrompt,
                                       modelId, seed, createdAt)
       VALUES (?, 'b', ?, 'q', 'wide', 0, 'd', ?, 'full', 'z-image-turbo', 1, ?)`,
      id,
      maker,
      `an idea ${id}`,
      at(minute),
    )
  }
  await put('brainstorm/image/idea-a/latest.webp', 'idea', 'image/webp')
  // Runs an app or an agent queued; system projects and failed runs are nobody's work.
  await job('findTheDifferences', 'app-a', 'image', 10, 'webp')
  await put('findTheDifferences/image/app-a/latest.webp', 'app', 'image/webp')
  await job('_bench', 'bench-a', 'image', 11, 'webp')
  await job('adhoc', 'failed-a', 'image', 12, null, 'failed')
})

afterAll(async () => {
  await worker.dispose()
})

describe('the library', () => {
  it('lists every finished asset of the team with its maker, newest first', async () => {
    const { items, next } = await page()
    expect(ids(items)).toEqual([
      'run.app-a',
      'sound.sound-a',
      'song.song-a',
      'model.mesh-a',
      'drawing.svg-a',
      'picture.pic-b',
      'picture.pic-a',
    ])
    expect(next).toBeNull()
    const byId = new Map(items.map((item) => [item.id, item]))
    expect(byId.get('picture.pic-a')).toEqual({
      id: 'picture.pic-a',
      kind: 'picture',
      title: 'A harbour in fog',
      prompt: 'A harbour in fog',
      maker: { id: owner, name: 'owner' },
      project: '__prototype__',
      model: 'z-image-turbo',
      machine: 'worker-1',
      madeAt: at(1),
      asset: '__prototype__/image/pic-a',
      file: `${ITEMS}/picture.pic-a/file`,
      face: `${ITEMS}/picture.pic-a/face`,
      width: null,
      height: null,
      wantsPoster: true,
    })
    expect(byId.get('picture.pic-b')).toMatchObject({
      maker: { id: maker, name: 'Jay' },
      machine: null,
    })
    expect(byId.get('song.song-a')).toMatchObject({
      kind: 'song',
      title: 'Harbour Lights',
      asset: '__prototype__/music/song-a',
    })
    expect(byId.get('sound.sound-a')).toMatchObject({ kind: 'sound', face: null, madeAt: at(7) })
    expect(byId.get('model.mesh-a')).toMatchObject({ kind: 'model', title: null })
    expect(byId.get('run.app-a')).toMatchObject({ maker: null, project: 'findTheDifferences' })
  })

  it('finds assets by kind and by words', async () => {
    expect(ids((await page('?kind=picture')).items)).toEqual([
      'run.app-a',
      'picture.pic-b',
      'picture.pic-a',
    ])
    expect(ids((await page('?words=FOX')).items)).toEqual(['picture.pic-b'])
    expect(ids((await page('?words=jay&kind=drawing')).items)).toEqual(['drawing.svg-a'])
    expect((await worker.request(`${ITEMS}?kind=video`, { cookie })).status).toBe(400)
  })

  it('lists what one member made, by their id or as me', async () => {
    const mine = ['song.song-a', 'model.mesh-a', 'picture.pic-a']
    expect(ids((await page('?maker=me')).items)).toEqual(mine)
    expect(ids((await page(`?maker=${owner}`)).items)).toEqual(mine)
    expect(ids((await page(`?maker=${maker}&kind=picture`)).items)).toEqual(['picture.pic-b'])
    expect((await page('?maker=nobody')).items).toEqual([])
  })

  it('reads in pages', async () => {
    const first = await page('?limit=3')
    expect(ids(first.items)).toEqual(['run.app-a', 'sound.sound-a', 'song.song-a'])
    const second = await page(`?limit=3&cursor=${encodeURIComponent(first.next ?? '')}`)
    expect(ids(second.items)).toEqual(['model.mesh-a', 'drawing.svg-a', 'picture.pic-b'])
    const last = await page(`?limit=3&cursor=${encodeURIComponent(second.next ?? '')}`)
    expect(ids(last.items)).toEqual(['picture.pic-a'])
    expect(last.next).toBeNull()
    expect((await worker.request(`${ITEMS}?cursor=nonsense`, { cookie })).status).toBe(400)
  })

  it('reads one asset by its id', async () => {
    const response = await worker.request(`${ITEMS}/model.mesh-a`, { cookie })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      id: 'model.mesh-a',
      file: `${ITEMS}/model.mesh-a/file`,
      face: `${ITEMS}/model.mesh-a/face`,
    })
    expect((await worker.request(`${ITEMS}/picture.pic-failed`, { cookie })).status).toBe(404)
  })

  it('serves an asset’s file and the picture that shows it', async () => {
    const text = async (path: string) => {
      const response = await worker.request(path, { cookie })
      return [response.status, response.status === 200 ? await response.text() : null] as const
    }
    expect(await text(`${ITEMS}/picture.pic-a/file`)).toEqual([200, 'webp pic-a'])
    expect(await text(`${ITEMS}/model.mesh-a/file`)).toEqual([200, 'glb'])
    expect(await text(`${ITEMS}/model.mesh-a/face`)).toEqual([200, 'png of the mesh'])
    expect(await text(`${ITEMS}/song.song-a/file`)).toEqual([200, 'mp3'])
    expect(await text(`${ITEMS}/song.song-a/face`)).toEqual([200, 'cover'])
    expect(await text(`${ITEMS}/idea.idea-a/face`)).toEqual([404, null])
    expect(await text(`${ITEMS}/run.idea-a/file`)).toEqual([404, null])
    expect(await text(`${ITEMS}/run.app-a/file`)).toEqual([200, 'app'])
    expect(await text(`${ITEMS}/sound.sound-a/face`)).toEqual([404, null])
    expect(await text(`${ITEMS}/picture.pic-failed/file`)).toEqual([404, null])
    expect(await text(`${ITEMS}/run.bench-a/file`)).toEqual([404, null])
    expect(await text(`${ITEMS}/nothing/file`)).toEqual([404, null])
  })

  it('keeps the picture a 3D model was made from to its maker', async () => {
    const other = await worker.signIn(MAKER_EMAIL)
    const seen = await worker.request(`${ITEMS}/model.mesh-a`, { cookie: other })
    expect(await seen.json()).toMatchObject({ id: 'model.mesh-a', face: null })
    const listed = await worker.request(`${ITEMS}?kind=model`, { cookie: other })
    const { items } = await listed.json<LibraryPage>()
    expect(items.map((item) => item.face)).toEqual([null])
    expect((await worker.request(`${ITEMS}/model.mesh-a/face`, { cookie: other })).status).toBe(404)
    expect((await worker.request(`${ITEMS}/model.mesh-a/file`, { cookie: other })).status).toBe(200)
    expect((await worker.request(`${ITEMS}/model.mesh-a/face`, { cookie })).status).toBe(200)
  })

  it('keeps one picture of a 3D model, taken by whoever opens it first, for the whole team', async () => {
    const other = await worker.signIn(MAKER_EMAIL)
    const model = `${ITEMS}/model.mesh-a`
    const read = async (as: string) =>
      (await worker.request(model, { cookie: as })).json<LibraryItem>()
    const put = (body: Uint8Array) =>
      worker.request(`${model}/poster`, { method: 'PUT', cookie: other, body: new Blob([body]) })
    expect(await read(other)).toMatchObject({ wantsPoster: true, face: null })
    expect(await read(cookie)).toMatchObject({ wantsPoster: true, face: `${model}/face` })

    const taken = await put(pngOf(640, 640))
    expect(taken.status).toBe(201)
    const pictured = { wantsPoster: false, face: `${model}/face?v=poster`, width: 640, height: 640 }
    expect(await taken.json()).toMatchObject(pictured)
    // The picture of the model takes the place of the one its maker put in, for its maker too.
    for (const reader of [other, cookie]) {
      expect(await read(reader)).toMatchObject(pictured)
      const face = await worker.request(`${model}/face?v=poster`, { cookie: reader })
      expect(face.headers.get('content-type')).toBe('image/png')
      expect(new Uint8Array(await face.arrayBuffer())).toEqual(pngOf(640, 640))
    }
    expect((await put(pngOf(320, 320))).status).toBe(409)
    expect(await read(cookie)).toMatchObject(pictured)
  })

  it('shows a picture by its small version once one is kept, and still opens the picture itself', async () => {
    const path = `${ITEMS}/picture.pic-a`
    const read = async () => (await worker.request(path, { cookie })).json<LibraryItem>()
    const served = async (url: string) => (await worker.request(url, { cookie })).text()
    expect(await read()).toMatchObject({ wantsPoster: true, face: `${path}/face` })
    expect(await served(`${path}/face`)).toBe('webp pic-a')

    const small = pngOf(640, 480)
    const kept = await worker.request(`${path}/poster`, {
      method: 'PUT',
      cookie,
      body: new Blob([small]),
    })
    expect(kept.status).toBe(201)
    expect(await read()).toMatchObject({ wantsPoster: false, face: `${path}/face?v=poster` })
    const face = await worker.request(`${path}/face?v=poster`, { cookie })
    expect(new Uint8Array(await face.arrayBuffer())).toEqual(small)
    expect(await served(`${path}/file`)).toBe('webp pic-a')
    await run(`DELETE FROM assetPoster WHERE asset = '__prototype__/image/pic-a'`)
  })

  it('shows an app’s picture by its small version too, until the app makes it again', async () => {
    await job('findTheDifferences', 'app-again', 'image', 0, 'webp')
    await put('findTheDifferences/image/app-again/latest.webp', 'app', 'image/webp')
    const path = `${ITEMS}/run.app-again`
    const read = async () => (await worker.request(path, { cookie })).json<LibraryItem>()
    expect(await read()).toMatchObject({ wantsPoster: true, width: null, height: null })
    const kept = await worker.request(`${path}/poster`, {
      method: 'PUT',
      cookie,
      body: new Blob([pngOf(640, 480)]),
    })
    expect(kept.status).toBe(201)
    const small = { wantsPoster: false, face: `${path}/face?v=poster`, width: 640, height: 480 }
    expect(await read()).toMatchObject(small)

    // The app makes it again under the same name: its old small version goes with its old file.
    await run(
      `INSERT INTO studioWorkers (id, machineName, username, agentVersion, authTokenHash)
       VALUES ('worker-again', 'again', 'again', '1', ?)`,
      await hashToken('again'),
    )
    await run(
      `UPDATE graphicsJobs SET status = 'claimed', claimedBy = 'worker-again' WHERE id = 'app-again'`,
    )
    const form = new FormData()
    form.set('image', new Blob([webpOf('made again')]), 'result.webp')
    form.set('ext', 'webp')
    const completed = await worker.request(
      '/graphics/api/workers/worker-again/jobs/app-again/complete',
      { method: 'POST', headers: { authorization: 'Bearer again' }, body: form },
    )
    expect(completed.status).toBe(200)
    expect(await read()).toMatchObject({ wantsPoster: true, face: `${path}/face` })
    const face = await worker.request(`${path}/face`, { cookie })
    expect(await face.arrayBuffer()).toEqual(webpOf('made again'))
    const { objects } = await worker.env.STUDIO_ASSETS.list({
      prefix: 'findTheDifferences/image/app-again/poster-',
    })
    expect(objects).toEqual([])
    await run(`DELETE FROM graphicsJobs WHERE id = 'app-again'`)
  })

  it('takes a picture of a 3D model or a picture only, and only a picture', async () => {
    const put = async (id: string, body: Uint8Array) =>
      (
        await worker.request(`${ITEMS}/${id}/poster`, {
          method: 'PUT',
          cookie,
          body: new Blob([body]),
        })
      ).status
    await run(
      `INSERT INTO studioPlaygroundMeshes (id, uid, modelId, status, pictureKey, assetKey, seed, createdAt)
       VALUES ('mesh-b', ?, 'trellis2-ultrashape', 'done', 'x', '__prototype__/mesh/mesh-b', 1, '2026-01-01T00:00:00.000Z')`,
      owner,
    )
    expect(await put('song.song-a', pngOf(640, 640))).toBe(400)
    expect(await put('model.nothing', pngOf(640, 640))).toBe(404)
    expect(await put('model.mesh-b', new TextEncoder().encode('<svg/>'))).toBe(422)
    expect(await put('model.mesh-b', pngOf(4000, 4000))).toBe(422)
    expect(await put('model.mesh-b', new Uint8Array(1_100_000))).toBe(413)
    await run(`DELETE FROM studioPlaygroundMeshes WHERE id = 'mesh-b'`)
  })

  it('never serves an upload, not even by its id', async () => {
    expect((await worker.request(`${ITEMS}/picture.pic-upload`, { cookie })).status).toBe(404)
    expect((await worker.request(`${ITEMS}/picture.pic-upload/file`, { cookie })).status).toBe(404)
    expect(ids((await page('?words=my own photograph')).items)).toEqual([])
  })

  it('draws a drawing stored as plain bytes, and lets no file run as a page of the studio', async () => {
    for (const part of ['file', 'face']) {
      const drawing = await worker.request(`${ITEMS}/drawing.svg-a/${part}`, { cookie })
      expect(drawing.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8')
    }
    for (const id of ['drawing.svg-a', 'picture.pic-a', 'run.app-a']) {
      const { headers } = await worker.request(`${ITEMS}/${id}/file`, { cookie })
      expect(headers.get('content-security-policy')).toContain('sandbox')
      expect(headers.get('x-content-type-options')).toBe('nosniff')
    }
  })

  it('names the file after the asset when it is downloaded', async () => {
    const response = await worker.request(`${ITEMS}/song.song-a/file`, { cookie })
    expect(response.headers.get('content-disposition')).toBe(
      'inline; filename="harbour-lights.mp3"',
    )
  })

  it('shows the runs from before extensions were kept once 0020 marks them', async () => {
    await job('adhoc', 'old-run', 'image', 30, null)
    await put('adhoc/image/old-run/latest.webp', 'old run', 'image/webp')
    expect(ids((await page('?words=old-run')).items)).toEqual([])
    const statements = (await readFile(resolve(import.meta.dirname, MIGRATION), 'utf8')).split(
      '--> statement-breakpoint',
    )
    for (const statement of statements) await run(statement)
    expect(ids((await page('?words=old-run')).items)).toEqual(['run.old-run'])
  })

  it('shows a run that finished before its maker’s page read it, but not an edit awaiting its blend', async () => {
    await job('__prototype__', 'mesh-late', 'mesh', 40, 'glb')
    await run(
      `INSERT INTO studioPlaygroundMeshes (id, uid, modelId, status, pictureKey, seed, createdAt)
       VALUES ('mesh-late', ?, 'trellis2-ultrashape', 'pending', '__prototype__/run-inputs/mesh-a-picture', 1, ?)`,
      owner,
      at(40),
    )
    await put('__prototype__/mesh/mesh-late/latest.glb', 'late glb', 'model/gltf-binary')
    for (const [id, status, origin, minute] of [
      ['pic-late', 'pending', 'generate', 41],
      ['edit-late', 'landed', 'edit', 42],
    ] as const) {
      await job('__prototype__', `${id}-run`, 'image', minute, 'webp')
      await run(
        `INSERT INTO studioPlaygroundImages (id, uid, origin, prompt, modelId, route, runId, status, createdAt)
         VALUES (?, ?, ?, 'late', 'z-image-turbo', 'local', ?, ?, ?)`,
        id,
        owner,
        origin,
        `${id}-run`,
        status,
        at(minute),
      )
      await put(`__prototype__/image/${id}-run/latest.webp`, `webp ${id}`, 'image/webp')
    }
    await job('__prototype__', 'song-late', 'music', 43, 'mp3')
    await run(
      `INSERT INTO studioMusicJobs (id, game, prompt, status, createdBy, createdAt, updatedAt)
       VALUES ('song-late', '__prototype__', 'late song', 'processing', ?, ?, ?)`,
      owner,
      at(43),
      at(43),
    )
    await put('__prototype__/music/song-late/latest.mp3', 'late mp3', 'audio/mpeg')

    expect(ids((await page('?limit=3')).items)).toEqual([
      'song.song-late',
      'picture.pic-late',
      'model.mesh-late',
    ])
    const text = async (path: string) => (await worker.request(path, { cookie })).text()
    expect(await text(`${ITEMS}/model.mesh-late/file`)).toBe('late glb')
    expect(await text(`${ITEMS}/picture.pic-late/face`)).toBe('webp pic-late')
    expect(await text(`${ITEMS}/song.song-late/file`)).toBe('late mp3')
  })

  it('asks who is calling', async () => {
    expect((await worker.request(ITEMS)).status).toBe(401)
  })
})

describe('the wall', () => {
  it('gathers what is alike into bursts, page by page', async () => {
    const at = (minute: number) => `2026-12-19T10:${String(minute).padStart(2, '0')}:00.000Z`
    const sprites = ['cat', 'dog', 'owl', 'fox', 'elk']
    for (const [index, animal] of sprites.entries()) {
      await run(
        `INSERT INTO studioPlaygroundImages (id, uid, origin, prompt, status, assetKey, width, height, createdAt)
         VALUES (?, ?, 'generate', ?, 'done', ?, 1360, 1024, ?)`,
        `sprite-${animal}`,
        maker,
        `Tiny burst test sprite of ${animal}`,
        `__prototype__/image/sprite-${animal}`,
        at(index * 2),
      )
      await job('burstApp', `tile-${animal}`, 'image', 0, 'webp')
      await run(
        `UPDATE graphicsJobs SET completedAt = ?, prompt = ? WHERE id = ?`,
        at(index * 2 + 1),
        `burst test ${animal} tile`,
        `tile-${animal}`,
      )
    }
    const bursts = async (query: string) => {
      const response = await worker.request(`${BURSTS}?words=burst test&${query}`, { cookie })
      expect(response.status).toBe(200)
      return response.json<LibraryBurstPage>()
    }
    const first = await bursts('limit=3')
    expect(first.bursts.map((burst) => [burst.lead.id, burst.members.length])).toEqual([
      ['run.tile-elk', 1],
      ['picture.sprite-elk', 2],
      ['run.tile-fox', 1],
    ])
    expect(first.bursts[1]?.lead).toMatchObject({ width: 1360, height: 1024 })
    expect(first.bursts[1]?.members[1]).toEqual({
      id: 'picture.sprite-fox',
      face: `${ITEMS}/picture.sprite-fox/face`,
      wantsPoster: true,
    })
    const rest = await bursts(`limit=9&cursor=${encodeURIComponent(first.next ?? '')}`)
    expect(rest.next).toBeNull()
    // Nothing is lost or shown twice where the pages meet.
    const seen = [...first.bursts, ...rest.bursts].flatMap((burst) =>
      burst.members.map((member) => member.id),
    )
    expect(seen.toSorted()).toEqual(
      sprites.flatMap((each) => [`picture.sprite-${each}`, `run.tile-${each}`]).toSorted(),
    )
  })
})
