import { beforeEach, describe, expect, it } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import { aPlayerUid } from '../../../shared/kernel/testing'
import { parseModelSourceJson } from '../../generation/server/WorkerConnections/parseModelSource'
import { BrainstormRepository } from './repository'
import {
  currentLenses,
  isoOf,
  NEVER_QUEUED,
  pictureStateOf,
  type NewQuery,
  type StoredPicture,
} from './rows'
import { recordWordCall } from './wordCall.fixture'

const WEBBER = aPlayerUid('webber')
const OTHER = aPlayerUid('other')
const NOW = '2026-11-14T12:00:00.000Z'

let database: TestDatabase
let repository: BrainstormRepository

const query = (over: Partial<NewQuery> & Pick<NewQuery, 'id'>): NewQuery => ({
  brainstormId: 'b1',
  uid: WEBBER,
  parentId: null,
  kind: 'root',
  title: 'A high street',
  text: 'How can a small town make its high street lively again?',
  setIndex: 0,
  position: 0,
  createdAt: NOW,
  ...over,
})

const picture = (over: Partial<StoredPicture> & Pick<StoredPicture, 'id'>): StoredPicture => ({
  brainstormId: 'b1',
  uid: WEBBER,
  queryId: 'q1',
  slot: 'wide',
  position: 0,
  direction: 'Market stalls',
  prompt: 'A street market at dusk',
  fullPrompt: 'A street market at dusk. Flat vector illustration',
  modelId: 'flux2-klein-4b',
  seed: 7,
  createdAt: NOW,
  ...over,
})

const job = async (id: string, status: string, lastError: string | null = null) => {
  await database
    .prepare(
      "INSERT INTO graphicsJobs (id, gameId, status, lastError, updatedAt) VALUES (?, 'brainstorm', ?, ?, '2026-11-14 12:00:05')",
    )
    .bind(id, status, lastError)
    .run()
}

const jobStatus = async (id: string) =>
  (await database
    .prepare('SELECT status, lastError FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ status: string; lastError: string | null }>()) ?? null

const brainstorm = async (uid = WEBBER, id = 'b1', rootId = 'q1') =>
  repository.createBrainstorm(
    {
      id,
      uid,
      title: 'A high street',
      rootQueryId: rootId,
      focusQueryId: rootId,
      pictureStyle: 'illustration',
      pictureModelId: null,
      galleryAngles: 16,
      createdAt: NOW,
      updatedAt: NOW,
    },
    query({ id: rootId, brainstormId: id, uid }),
  )

beforeEach(() => {
  database = migratedTestDatabase()
  repository = new BrainstormRepository(database)
})

describe('pictureStateOf', () => {
  it('reads a picture state from its job (brainstorming.md, Pictures: State)', () => {
    expect(pictureStateOf('queued', null)).toEqual({ state: 'queued', error: null })
    expect(pictureStateOf('claimed', null)).toEqual({ state: 'running', error: null })
    expect(pictureStateOf('done', null)).toEqual({ state: 'done', error: null })
    expect(pictureStateOf('failed', 'Superseded')).toEqual({ state: 'superseded', error: null })
    expect(pictureStateOf('failed', 'out of memory')).toEqual({
      state: 'failed',
      error: 'out of memory',
    })
    expect(pictureStateOf(null, null)).toEqual({ state: 'failed', error: NEVER_QUEUED })
  })
})

describe('isoOf', () => {
  it('reads a D1 time as ISO-8601 UTC and keeps an ISO time', () => {
    expect(isoOf('2026-11-14 12:00:05')).toBe('2026-11-14T12:00:05.000Z')
    expect(isoOf(NOW)).toBe(NOW)
  })
})

describe('currentLenses', () => {
  it('keeps the last written set of each lens and no idea pictures (brainstorming.md, Shuffle)', () => {
    const rows = [
      { id: 'old', slot: 'wide' as const, createdAt: '2026-11-14T11:00:00.000Z' },
      { id: 'new', slot: 'wide' as const, createdAt: NOW },
      { id: 'deep', slot: 'deep' as const, createdAt: '2026-11-14T10:00:00.000Z' },
      { id: 'idea', slot: 'idea' as const, createdAt: NOW },
    ]
    expect(currentLenses(rows).map((row) => row.id)).toEqual(['new', 'deep'])
  })
})

describe('BrainstormRepository', () => {
  it('lists, reads and counts an operator’s own brainstorms only (brainstorming.md, Access)', async () => {
    await brainstorm()
    await brainstorm(OTHER, 'b2', 'q2')
    expect(await repository.listBrainstorms(WEBBER)).toEqual([
      { id: 'b1', title: 'A high street', updatedAt: NOW },
    ])
    expect(await repository.countBrainstorms(WEBBER)).toBe(1)
    expect(await repository.getBrainstorm(WEBBER, 'b2')).toBeNull()
    expect(await repository.getQuery(WEBBER, 'q2')).toBeNull()
    expect((await repository.getQuery(WEBBER, 'q1'))?.directionsState).toBe('idle')
  })

  it('claims a part once, and again only when its claim went stale (blueprint A5)', async () => {
    await brainstorm()
    const root = { uid: WEBBER, id: 'q1' }
    expect(await repository.claimPart(root, 'directions', 'write', NOW, NOW)).toBe(true)
    expect(await repository.claimPart(root, 'directions', 'write', NOW, NOW)).toBe(false)
    expect(
      await repository.claimPart(root, 'directions', 'write', NOW, '2026-11-14T12:01:00.000Z'),
    ).toBe(true)
    expect(await repository.claimPart({ uid: OTHER, id: 'q1' }, 'wide', 'write', NOW, NOW)).toBe(
      false,
    )
  })

  it('claims more directions only from done, and a lens again from done or failed', async () => {
    await brainstorm()
    const root = { uid: WEBBER, id: 'q1' }
    expect(await repository.claimPart(root, 'directions', 'more', NOW, NOW)).toBe(false)
    await repository.settlePart(root, 'directions', 'done', null)
    expect(await repository.claimPart(root, 'directions', 'more', NOW, NOW)).toBe(true)
    await repository.settlePart(root, 'wide', 'failed', 'wordsUnreadable')
    expect(await repository.claimPart(root, 'wide', 'again', NOW, NOW)).toBe(true)
    expect((await repository.getQuery(WEBBER, 'q1'))?.wideError).toBeNull()
  })

  it('builds a base query’s view: trail, directions with ideas, pictures with their job state', async () => {
    await brainstorm()
    await repository.insertQueries([
      query({ id: 'd1', parentId: 'q1', kind: 'broaden', title: 'Wider', position: 0 }),
      query({ id: 'd2', parentId: 'q1', kind: 'stepBack', title: 'Back', position: 1 }),
      query({ id: 't1', parentId: 'q1', kind: 'typed', title: 'Mine' }),
    ])
    await repository.ideas.insertIdeas(
      [
        {
          id: 'i1',
          brainstormId: 'b1',
          uid: WEBBER,
          queryId: 'd1',
          position: 0,
          title: 'Pop-ups',
          body: 'Lend empty shops.',
          pictureId: 'pi1',
          createdAt: NOW,
        },
      ],
      [picture({ id: 'pi1', queryId: 'd1', slot: 'idea', direction: 'Pop-ups' })],
    )
    await repository.pictures.insertPictures([
      picture({ id: 'p1' }),
      picture({ id: 'p2', position: 1 }),
      picture({ id: 'p3', slot: 'deep' }),
    ])
    await job('p1', 'done')
    await job('p2', 'claimed')
    await job('pi1', 'failed', 'Superseded')
    const d1 = await repository.getQuery(WEBBER, 'd1')
    if (d1 === null) throw new Error('d1')
    const view = await repository.viewOf(d1)
    expect(view.trail).toEqual([
      { id: 'q1', title: 'A high street' },
      { id: 'd1', title: 'Wider' },
    ])
    const rootView = await repository.viewOf((await repository.getQuery(WEBBER, 'q1'))!)
    expect(rootView.directions.map((direction) => direction.id)).toEqual(['d1', 'd2'])
    expect(rootView.typed.map((typed) => typed.id)).toEqual(['t1'])
    expect(rootView.directions[0]?.ideas[0]?.picture?.state).toBe('superseded')
    expect(rootView.pictures.map((each) => [each.id, each.state, each.imagePath])).toEqual([
      ['p3', 'failed', null],
      ['p1', 'done', '/api/v1/brainstorm/pictures/p1/image'],
      ['p2', 'running', null],
    ])
    expect(rootView.pictures.find((each) => each.id === 'p1')?.queuedAt).toBe(
      '2026-11-14T12:00:05.000Z',
    )
    // A machine that turned p2 down wrote its row since; it has waited all the same.
    await database
      .prepare("UPDATE graphicsJobs SET queuedAt = '2026-11-14T11:59:00.000Z' WHERE id = 'p2'")
      .run()
    const waited = await repository.viewOf((await repository.getQuery(WEBBER, 'q1'))!)
    expect(waited.pictures.find((each) => each.id === 'p2')?.queuedAt).toBe(
      '2026-11-14T11:59:00.000Z',
    )
    const statuses = await repository.pictureStatuses((await repository.getQuery(WEBBER, 'q1'))!)
    expect(statuses.map((status) => status.id).toSorted()).toEqual(['p1', 'p2', 'p3', 'pi1'])
  })

  it('focuses a query, setting aside the operator’s queued pictures of other queries only (brainstorming.md, Expanding)', async () => {
    await brainstorm()
    await brainstorm(OTHER, 'b2', 'q2')
    await repository.insertQueries([
      query({ id: 'd1', parentId: 'q1', kind: 'deepen', title: 'Deeper' }),
      query({ id: 't1', parentId: 'q1', kind: 'typed', title: 'Mine' }),
    ])
    await repository.pictures.insertPictures([
      picture({ id: 'keep' }),
      picture({ id: 'idea', queryId: 'd1', slot: 'idea' }),
      picture({ id: 'typed', queryId: 't1' }),
      picture({ id: 'gone', queryId: 'elsewhere' }),
      picture({ id: 'running', queryId: 'elsewhere' }),
      picture({ id: 'theirs', queryId: 'q2', brainstormId: 'b2', uid: OTHER }),
    ])
    for (const id of ['keep', 'idea', 'typed', 'gone', 'theirs']) await job(id, 'queued')
    await job('running', 'claimed')
    await repository.updateBrainstorm(WEBBER, 'b1', { focusQueryId: 'd1' }, NOW)
    expect(await repository.focus({ uid: WEBBER, id: 'b1' }, 'q1', NOW)).toBe(2)
    expect((await repository.getBrainstorm(WEBBER, 'b1'))?.focusQueryId).toBe('q1')
    expect(await jobStatus('gone')).toEqual({ status: 'failed', lastError: 'Superseded' })
    expect((await jobStatus('typed'))?.status).toBe('failed')
    expect((await jobStatus('keep'))?.status).toBe('queued')
    expect((await jobStatus('idea'))?.status).toBe('queued')
    expect((await jobStatus('running'))?.status).toBe('claimed')
    expect((await jobStatus('theirs'))?.status).toBe('queued')
  })

  it('counts the operator’s pictures queued or running (brainstorming.md, Pictures: Limit)', async () => {
    await repository.pictures.insertPictures([
      picture({ id: 'a' }),
      picture({ id: 'b' }),
      picture({ id: 'c' }),
    ])
    await job('a', 'queued')
    await job('b', 'claimed')
    await job('c', 'done')
    expect(await repository.pictures.countInFlightPictures(WEBBER)).toBe(2)
    expect(await repository.pictures.countInFlightPictures(OTHER)).toBe(0)
  })

  it('clears a lens: unsaved pictures deleted and set aside, saved ones kept', async () => {
    await brainstorm()
    await repository.pictures.insertPictures([picture({ id: 'saved' }), picture({ id: 'plain' })])
    await job('plain', 'queued')
    await repository.saved.save({
      id: 's1',
      brainstormId: 'b1',
      uid: WEBBER,
      kind: 'picture',
      refId: 'saved',
      createdAt: NOW,
    })
    expect(await repository.pictures.clearLens(WEBBER, 'q1', 'wide')).toEqual(['plain'])
    expect(await repository.pictures.getPicture(WEBBER, 'plain')).toBeNull()
    expect(await repository.pictures.getPicture(WEBBER, 'saved')).not.toBeNull()
    expect((await jobStatus('plain'))?.lastError).toBe('Superseded')
  })

  it('pins a query once, moving it to the top with the new view (brainstorming.md, Pins)', async () => {
    await brainstorm()
    await repository.insertQueries([
      query({ id: 'd1', parentId: 'q1', kind: 'broaden', title: 'Wider' }),
    ])
    const first = await repository.pins.pin({
      id: 'n1',
      brainstormId: 'b1',
      uid: WEBBER,
      queryId: 'q1',
      view: 'map',
      createdAt: NOW,
    })
    const again = await repository.pins.pin({
      id: 'n2',
      brainstormId: 'b1',
      uid: WEBBER,
      queryId: 'q1',
      view: 'list',
      createdAt: '2026-11-14T13:00:00.000Z',
    })
    expect(again).toBe(first)
    expect(await repository.pins.pinsOf(WEBBER, 'b1')).toEqual([
      {
        id: 'n1',
        queryId: 'q1',
        view: 'list',
        text: 'How can a small town make its high street lively again?',
        directionTitles: ['Wider'],
      },
    ])
    expect(await repository.pins.deletePin(OTHER, 'n1')).toBe(false)
    expect(await repository.pins.deletePin(WEBBER, 'n1')).toBe(true)
  })

  it('saves a picture and an idea once each (brainstorming.md, Pins and saved resources)', async () => {
    await brainstorm()
    await repository.ideas.insertIdeas(
      [
        {
          id: 'i1',
          brainstormId: 'b1',
          uid: WEBBER,
          queryId: 'd1',
          position: 0,
          title: 'Pop-ups',
          body: 'Lend empty shops.',
          pictureId: null,
          createdAt: NOW,
        },
      ],
      [],
    )
    await repository.pictures.insertPictures([picture({ id: 'p1' })])
    const saved = { brainstormId: 'b1', uid: WEBBER, createdAt: NOW }
    const one = await repository.saved.save({ ...saved, id: 's1', kind: 'picture', refId: 'p1' })
    const twice = await repository.saved.save({ ...saved, id: 's2', kind: 'picture', refId: 'p1' })
    expect(twice?.id).toBe(one?.id)
    await repository.saved.save({ ...saved, id: 's3', kind: 'idea', refId: 'i1' })
    const all = await repository.saved.savedOf(WEBBER, 'b1')
    expect(all.map((each) => each.kind).toSorted()).toEqual(['idea', 'picture'])
    expect(await repository.saved.unsave(OTHER, 's1')).toBe(false)
    expect(await repository.saved.unsave(WEBBER, 's1')).toBe(true)
  })

  it('deletes a brainstorm’s rows and sets its queued jobs aside, nobody else’s', async () => {
    await brainstorm()
    await brainstorm(OTHER, 'b2', 'q2')
    await repository.pictures.insertPictures([
      picture({ id: 'p1' }),
      picture({ id: 'p2', uid: OTHER, brainstormId: 'b2', queryId: 'q2' }),
    ])
    await job('p1', 'queued')
    await job('p2', 'queued')
    expect(await repository.deleteBrainstorm(WEBBER, 'b1')).toEqual(['p1'])
    expect(await repository.getBrainstorm(WEBBER, 'b1')).toBeNull()
    expect(await repository.getQuery(WEBBER, 'q1')).toBeNull()
    expect((await jobStatus('p1'))?.lastError).toBe('Superseded')
    expect((await jobStatus('p2'))?.status).toBe('queued')
    expect(await repository.deleteBrainstorm(WEBBER, 'b2')).toEqual([])
    expect(await repository.getBrainstorm(OTHER, 'b2')).not.toBeNull()
  })

  it('sums a day’s neurons across operators and counts one operator’s recent calls', async () => {
    const call = {
      call: 'directions',
      model: 'm',
      ok: true,
      promptTokens: 1,
      completionTokens: 1,
      ms: 900,
    }
    await recordWordCall(repository.wordCalls, {
      ...call,
      id: 'w1',
      uid: WEBBER,
      day: '2026-11-14',
      neurons: 5.5,
      createdAt: NOW,
    })
    await recordWordCall(repository.wordCalls, {
      ...call,
      id: 'w2',
      uid: OTHER,
      day: '2026-11-14',
      neurons: 4,
      createdAt: NOW,
    })
    await recordWordCall(repository.wordCalls, {
      ...call,
      id: 'w3',
      uid: WEBBER,
      day: '2026-11-13',
      neurons: 100,
      createdAt: '2026-11-13T12:00:00.000Z',
    })
    expect(await repository.wordCalls.spentNeurons('2026-11-14')).toBe(9.5)
    expect(await repository.wordCalls.callsSince(WEBBER, '2026-11-14T11:59:00.000Z')).toBe(1)
  })

  it('lists the enabled picture models the registry seed holds, in the picker order (blueprint A11)', async () => {
    const models = await repository.pictures.pictureModels()
    expect(models.map((model) => model.id)).toEqual([
      'flux2-klein-4b',
      'z-image-turbo-q4_k_m.gguf',
      'flux1-schnell',
    ])
    expect(models[0]?.displayName).toBe('FLUX.2 klein 4B')
    await database.prepare("UPDATE studioModels SET enabled = 0 WHERE id = 'flux2-klein-4b'").run()
    expect((await repository.pictures.pictureModels()).map((model) => model.id)).toEqual([
      'z-image-turbo-q4_k_m.gguf',
      'flux1-schnell',
    ])
  })

  it('seeds FLUX.1 schnell as production enables it, its four files in roles a worker reads', async () => {
    const row = await database
      .prepare(
        "SELECT enabled, filesJson, cliDefaultsJson FROM studioModels WHERE id = 'flux1-schnell'",
      )
      .first<{ enabled: number; filesJson: string; cliDefaultsJson: string }>()
    expect(row?.enabled).toBe(1)
    const source = parseModelSourceJson(
      `{"engine":"sd-cpp","files":${row?.filesJson ?? '[]'},"cliDefaults":${row?.cliDefaultsJson ?? '{}'}}`,
    )
    expect(source?.files.map((file) => file.role)).toEqual([
      'diffusion-model',
      'text-encoder-t5xxl',
      'text-encoder-clip-l',
      'vae',
    ])
    expect(source?.files.every((file) => file.sha256?.length === 64)).toBe(true)
    expect(source?.cliDefaults).toMatchObject({ steps: 4, width: 512, keepWarmSeconds: 300 })
    await database.prepare("UPDATE studioModels SET enabled = 0 WHERE id = 'flux1-schnell'").run()
    expect((await repository.pictures.pictureModels()).map((model) => model.id)).not.toContain(
      'flux1-schnell',
    )
  })
})
