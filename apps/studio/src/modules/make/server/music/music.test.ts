// Rules: information-architecture.md (Make: Music); models-and-profiles.md ("Music model").
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { uploadAsset } from '../../../../server/storage'
import { putLatestAsset } from '../../../../server/storage/putLatestAsset'
import { mp3Of, wavOf, webpOf } from '../../../../server/test/mediaBytes'
import { DAILY_NEURON_BUDGET } from '../../../../shared/brainstorm/limits'
import type { SongRecord } from '../../../../shared/music/songs'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

const PROJECT = 'jukebox'

let worker: StudioWorker
let cookie: string

const generate = (body: Record<string, unknown>, on: StudioWorker = worker) =>
  on.request('/api/v1/music/generate', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ project: PROJECT, ...body }),
  })

const songs = async (): Promise<SongRecord[]> => {
  const response = await worker.request(`/api/v1/music/jobs?project=${PROJECT}`, { cookie })
  expect(response.status).toBe(200)
  return (await response.json<{ jobs: SongRecord[] }>()).jobs
}

/** The task a song queued, as the worker reads it. */
const taskOf = async (id: string): Promise<unknown> => {
  const parsed: unknown = JSON.parse((await queueJob(id))?.task ?? '{}')
  return parsed
}

const queueJob = (id: string) =>
  createGraphicsDatabase(worker.env.STUDIO_DB)
    .select()
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, PROJECT), eq(graphicsJobs.id, id)))
    .get()

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

describe('the music models', () => {
  it('lists the seeded ACE Music V1 Flash with its longest song and its parameters', async () => {
    const response = await worker.request('/api/v1/music/models', { cookie })
    const { models } = await response.json<{ models: Array<Record<string, unknown>> }>()
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({
      id: 'ace-music-v1-flash',
      displayName: 'ACE Music V1 Flash',
      maxSeconds: 600,
    })
    const parameters = (models[0]?.parameters ?? []) as Array<{ parameter: { key: string } }>
    expect(parameters.find((entry) => entry.parameter.key === 'cfg_scale')).toMatchObject({
      parameter: { key: 'cfg_scale', min: 1, max: 20 },
      original: 1,
      team: null,
      own: null,
      current: 1,
    })
  })

  it('makes Music a mode that can run', async () => {
    const response = await worker.request('/api/v1/playground/modes', { cookie })
    const modes = await response.json<{ ready: string[] }>()
    expect(modes.ready).toContain('music')
  })
})

describe('a song from a music model', () => {
  let ids: string[] = []

  it('queues one song per variation, each with the next seed and every option asked', async () => {
    const response = await generate({
      prompt: 'Upbeat indie pop, bright female vocal',
      lyrics: '[Verse]\nMorning light',
      duration: 60,
      seed: 41,
      variations: 2,
      bpm: 120,
      keyscale: 'D major',
      timesignature: 4,
      parameters: {
        abc: true,
        'sampling.music.temperature': 0.9,
        'sampling.music.top_k': 80,
        sampler: 'euler16',
        steps: 20,
        cfg_scale: 15,
      },
    })
    expect(response.status).toBe(202)
    const answer = await response.json<{ id: string; ids: string[]; status: string }>()
    expect(answer.ids).toHaveLength(2)
    expect(answer.id).toBe(answer.ids[0])
    ids = answer.ids

    const tasks = await Promise.all(ids.map(taskOf))
    expect(tasks).toEqual(
      [41, 42].map((seed) => ({
        kind: 'music',
        caption: 'Upbeat indie pop, bright female vocal',
        seed,
        ext: 'mp3',
        lyrics: '[Verse]\nMorning light',
        duration: 60,
        bpm: 120,
        keyscale: 'D major',
        timesignature: 4,
        options: {
          abc: true,
          sampling: { music: { temperature: 0.9, top_k: 80 } },
          sampler: 'euler16',
          steps: 20,
          cfg_scale: 15,
        },
      })),
    )
    const queued = await queueJob(ids[0] ?? '')
    expect(queued?.model).toBe('ace-music-v1-flash')
    expect(queued?.vramGbEstimate).toBe(11)
    expect(JSON.parse(queued?.modelSource ?? '{}')).toMatchObject({
      engine: 'ace-music',
      files: [],
      cliDefaults: { maxSeconds: 600, keepWarmSeconds: 600, maxVramGib: 12 },
    })
  })

  it('lists the songs waiting, with their seed and settings', async () => {
    const listed = await songs()
    const first = listed.find((song) => song.id === ids[0])
    expect(first).toMatchObject({
      status: 'pending',
      model: 'ace-music-v1-flash',
      seed: 41,
      settings: {
        lyrics: '[Verse]\nMorning light',
        duration: 60,
        bpm: 120,
        parameters: { abc: true, cfg_scale: 15 },
      },
      plan: null,
      assetKey: null,
    })
  })

  it('settles a landed song with its take and plan, and a failed one with its error', async () => {
    const [landed = '', failed = ''] = ids
    await uploadAsset(worker.env.STUDIO_ASSETS, {
      game: PROJECT,
      type: 'music',
      name: landed,
      data: mp3Of(),
      ext: 'mp3',
      createdBy: 'worker:w1',
    })
    const database = createGraphicsDatabase(worker.env.STUDIO_DB)
    const plan = {
      seed: 41,
      seconds: 59.2,
      plan: { bpm: 120, keyscale: 'D major', timesignature: '4', duration: 60, language: 'en' },
      score: 'X:1\nK:D\n',
    }
    await database
      .update(graphicsJobs)
      .set({ status: 'done', generationMeta: JSON.stringify(plan) })
      .where(eq(graphicsJobs.id, landed))
    await database
      .update(graphicsJobs)
      .set({ status: 'failed', lastError: 'the song ended failed: out of memory' })
      .where(eq(graphicsJobs.id, failed))

    const listed = await songs()
    expect(listed.find((song) => song.id === landed)).toMatchObject({
      status: 'done',
      assetKey: `${PROJECT}/music/${landed}/v1.mp3`,
      version: 1,
      plan,
    })
    expect(listed.find((song) => song.id === failed)).toMatchObject({
      status: 'failed',
      error: 'the song ended failed: out of memory',
    })
    const polled = await worker.request(`/api/v1/music/jobs/${landed}/poll`, {
      method: 'POST',
      cookie,
    })
    expect(await polled.json()).toEqual({ status: 'done', error: null })
    const kept = await worker.request(`/api/v1/music/jobs/${landed}/save`, {
      method: 'POST',
      cookie,
    })
    expect(await kept.json()).toEqual({
      assetKey: `${PROJECT}/music/${landed}/v1.mp3`,
      version: 1,
    })
  })

  it('makes an instrumental of lyrics marked Instrumental, and draws a seed when none is asked', async () => {
    const response = await generate({
      prompt: 'Calm harbour, solo piano',
      lyrics: '[Verse]\nwaves',
      makeInstrumental: true,
    })
    const { id } = await response.json<{ id: string }>()
    const task = await taskOf(id)
    expect(task).not.toHaveProperty('lyrics')
    expect(task).toHaveProperty('seed')
    expect(Number.isInteger(Reflect.get(Object(task), 'seed'))).toBe(true)
  })

  it('asks a loop of its length as wav, and settles it as a wav take', async () => {
    const response = await generate({ prompt: 'Dusty drums', duration: 20, loop: true })
    expect(response.status).toBe(202)
    const { id } = await response.json<{ id: string }>()
    expect(await taskOf(id)).toMatchObject({ kind: 'music', ext: 'wav', loop: true, duration: 20 })
    await uploadAsset(worker.env.STUDIO_ASSETS, {
      game: PROJECT,
      type: 'music',
      name: id,
      data: wavOf(),
      ext: 'wav',
      createdBy: 'worker:w1',
    })
    await createGraphicsDatabase(worker.env.STUDIO_DB)
      .update(graphicsJobs)
      .set({ status: 'done', generationMeta: JSON.stringify({ seed: 1, seconds: 20.24 }) })
      .where(eq(graphicsJobs.id, id))
    expect((await songs()).find((song) => song.id === id)).toMatchObject({
      status: 'done',
      assetKey: `${PROJECT}/music/${id}/v1.wav`,
      settings: { duration: 20, loop: true },
    })
  })

  it('makes a song with its owner’s overrides, the asked values over them', async () => {
    const override = (key: string, value: unknown) =>
      worker.request(`/api/v1/generation/models/ace-music-v1-flash/parameters/${key}`, {
        method: 'PUT',
        cookie,
        body: JSON.stringify({ value }),
      })
    expect((await override('redo', 32)).status).toBe(200)
    expect((await override('cfg_scale', 3)).status).toBe(200)
    try {
      const response = await generate({ prompt: 'jazz', parameters: { cfg_scale: 2 } })
      const { id } = await response.json<{ id: string }>()
      expect(await taskOf(id)).toMatchObject({ options: { redo: 32, cfg_scale: 2 } })
    } finally {
      await override('redo', null)
      await override('cfg_scale', null)
    }
  })

  it.each([
    ['a loop of no asked length', { loop: true }, 'loop needs a length'],
    ['a loop past two minutes', { loop: true, duration: 121 }, 'at most 120'],
    ['a song past the model', { duration: 601 }, 'at most 600'],
    ['a song of no length', { duration: 0 }, 'above 0'],
    ['a negative seed', { seed: -1 }, 'seed'],
    ['five variations', { variations: 5 }, 'variations'],
    ['an unknown model', { model: 'nope' }, 'no enabled music model'],
    ['text past the limit', { lyrics: 'la '.repeat(1400) }, '4096'],
    ['an unknown sampler', { parameters: { sampler: 'dpm' } }, 'Sampler (sampler) is one of'],
    ['guidance under its service’s floor', { parameters: { cfg_scale: 0.5 } }, 'from 1 to 20'],
    [
      'a repetition penalty under 1',
      { parameters: { 'sampling.music.penalty': 0.5 } },
      'from 1 to 2',
    ],
    [
      'a parameter the model lacks',
      { parameters: { concurrency: 2 } },
      'concurrency is no parameter',
    ],
    ['a tempo past the plan', { bpm: 400 }, 'tempo'],
  ])('refuses %s', async (_name, change, says) => {
    const response = await generate({ prompt: 'jazz', ...change })
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toContain(says)
  })
})

describe('Suno, when its key is set and no model is named', () => {
  it('refuses the options only a music model takes', async () => {
    const withKey = await startStudioWorker({ APIFRAME_API_KEY: 'key' })
    try {
      const signedIn = await withKey.signIn(OWNER_EMAIL)
      const response = await withKey.request('/api/v1/music/generate', {
        method: 'POST',
        cookie: signedIn,
        body: JSON.stringify({
          project: PROJECT,
          prompt: 'jazz',
          seed: 3,
          lyrics: 'la',
          loop: true,
        }),
      })
      expect(response.status).toBe(400)
      expect((await response.json<{ error: string }>()).error).toBe(
        'seed, lyrics, loop need a music model: Suno takes words, tags and a length',
      )
    } finally {
      await withKey.dispose()
    }
  })
})

describe('a song named by the studio\u2019s words model', () => {
  it('counts its neurons with Brainstorm\u2019s, and is still made once the free ones are spent', async () => {
    const run = vi.fn(async () => ({
      response: '{"title": "Neon Coast Drive", "imagePrompt": "a coast at night"}',
      usage: { neurons: 40 },
    }))
    const studio = await startStudioWorker({ AI: { run } as unknown as Ai })
    try {
      const signedIn = await studio.signIn(OWNER_EMAIL)
      const titleOfNewSong = async () => {
        const response = await studio.request('/api/v1/music/generate', {
          method: 'POST',
          cookie: signedIn,
          body: JSON.stringify({ project: PROJECT, prompt: 'Dreamy synthwave, warm pads' }),
        })
        expect(response.status).toBe(202)
        const { id } = await response.json<{ id: string }>()
        const row = await studio.env.STUDIO_DB.prepare(
          'SELECT title FROM studioMusicJobs WHERE id = ?',
        )
          .bind(id)
          .first<{ title: string }>()
        return row?.title
      }
      const spent = async () => {
        const response = await studio.request('/api/v1/brainstorm/words/budget', {
          cookie: signedIn,
        })
        return (await response.json<{ spentNeurons: number }>()).spentNeurons
      }

      expect(await titleOfNewSong()).toBe('Neon Coast Drive')
      expect(await spent()).toBe(40)

      await studio.env.STUDIO_DB.prepare('UPDATE brainstormWordCalls SET neurons = ?')
        .bind(DAILY_NEURON_BUDGET)
        .run()
      expect(await titleOfNewSong()).toBe('Dreamy Synthwave Warm')
      expect(run).toHaveBeenCalledTimes(1)
    } finally {
      await studio.dispose()
    }
  })
})

describe('a song\u2019s title and cover', () => {
  const rowOf = (id: string) =>
    worker.env.STUDIO_DB.prepare(
      'SELECT title, take, coverPrompt, coverRunId, coverRoute, coverKey, coverError FROM studioMusicJobs WHERE id = ?',
    )
      .bind(id)
      .first<{
        title: string | null
        take: number | null
        coverPrompt: string | null
        coverRunId: string | null
        coverRoute: string | null
        coverKey: string | null
        coverError: string | null
      }>()

  it('names a song without a title in three words of its description, and draws a cover for each take', async () => {
    const response = await generate({
      prompt: 'Upbeat indie pop, bright female vocal, jangly guitars',
      variations: 2,
    })
    const { ids } = await response.json<{ ids: string[] }>()
    const [first = '', second = ''] = ids
    const row = await rowOf(first)
    expect(row).toMatchObject({
      title: 'Upbeat Indie Pop',
      take: 1,
      coverRoute: 'local',
      coverError: null,
    })
    expect(row?.coverPrompt).toContain('Upbeat indie pop')
    expect((await rowOf(second))?.take).toBe(2)
    const cover = await queueJob(row?.coverRunId ?? '')
    expect(cover?.kind).toBe('image')
    expect(cover?.prompt).toContain('No text')
  })

  it('gives each take a picture of its own, drawn once the songs are in the queue', async () => {
    const response = await generate({ prompt: 'Low brass, slow drums', variations: 2 })
    const { ids } = await response.json<{ ids: string[] }>()
    const [first = '', second = ''] = ids
    const row = await rowOf(first)
    // Each take has a picture of its own, of another scene, under the one title.
    const other = await rowOf(second)
    expect(other?.title).toBe(row?.title)
    expect(other?.coverRunId).not.toBe(row?.coverRunId)
    expect(other?.coverPrompt).not.toBe(row?.coverPrompt)
    expect((await queueJob(other?.coverRunId ?? ''))?.prompt).toBe(other?.coverPrompt)
    // The songs are queued before their pictures: a picture takes longer than the maker should wait to listen.
    const queuedAt = async (id: string) =>
      (
        await worker.env.STUDIO_DB.prepare('SELECT rowid n FROM graphicsJobs WHERE id = ?')
          .bind(id)
          .first<{ n: number }>()
      )?.n ?? 0
    const songsQueued = await Promise.all(ids.map(queuedAt))
    const pictures = [row?.coverRunId ?? '', other?.coverRunId ?? '']
    const picturesQueued = await Promise.all(pictures.map(queuedAt))
    expect(Math.max(...songsQueued)).toBeLessThan(Math.min(...picturesQueued))
  })

  it('keeps the title the maker gave, and serves the cover once it is drawn', async () => {
    const response = await generate({ prompt: 'calm solo piano', title: '  Harbour   Lights ' })
    const { id } = await response.json<{ id: string }>()
    const row = await rowOf(id)
    expect(row?.title).toBe('Harbour Lights')
    expect(row?.take).toBeNull()
    const runId = row?.coverRunId ?? ''
    await putLatestAsset(worker.env.STUDIO_ASSETS, {
      game: PROJECT,
      type: 'image',
      name: runId,
      data: webpOf(),
      ext: 'webp',
    })
    await createGraphicsDatabase(worker.env.STUDIO_DB)
      .update(graphicsJobs)
      .set({ status: 'done' })
      .where(eq(graphicsJobs.id, runId))
    const listed = (await songs()).find((song) => song.id === id)
    expect(listed).toMatchObject({
      title: 'Harbour Lights',
      coverPath: `/api/v1/music/jobs/${id}/cover`,
      coverWaiting: false,
    })
    const served = await worker.request(`/api/v1/music/jobs/${id}/cover`, { cookie })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
  })

  it('says a cover that did not draw, and still lists the song', async () => {
    const response = await generate({ prompt: 'ambient drones', title: 'Low Tide' })
    const { id } = await response.json<{ id: string }>()
    const runId = (await rowOf(id))?.coverRunId ?? ''
    await createGraphicsDatabase(worker.env.STUDIO_DB)
      .update(graphicsJobs)
      .set({ status: 'failed', lastError: 'out of memory' })
      .where(eq(graphicsJobs.id, runId))
    expect((await songs()).find((song) => song.id === id)).toMatchObject({
      title: 'Low Tide',
      coverPath: null,
      coverWaiting: false,
    })
    expect((await rowOf(id))?.coverError).toBe('out of memory')
  })

  it('draws a picture on asking for a song that has none, and names it when nobody did', async () => {
    const response = await generate({ prompt: 'Slow piano over rain', title: 'Harbour Lights' })
    const { id } = await response.json<{ id: string }>()
    const first = await rowOf(id)
    const draw = (song: string) =>
      worker.request(`/api/v1/music/jobs/${song}/cover`, { method: 'POST', cookie })
    // Being drawn: asked again, nothing starts twice.
    expect((await draw(id)).status).toBe(409)

    await createGraphicsDatabase(worker.env.STUDIO_DB)
      .update(graphicsJobs)
      .set({ status: 'failed', lastError: 'out of memory' })
      .where(eq(graphicsJobs.id, first?.coverRunId ?? ''))
    const asked = await draw(id)
    expect(asked.status).toBe(202)
    expect((await asked.json<{ job: SongRecord }>()).job).toMatchObject({
      id,
      title: 'Harbour Lights',
      coverWaiting: true,
      coverPath: null,
    })
    const second = await rowOf(id)
    expect(second?.coverError).toBeNull()
    expect(second?.coverRunId).not.toBe(first?.coverRunId)
    expect((await queueJob(second?.coverRunId ?? ''))?.kind).toBe('image')

    // A song from before songs were named and drawn.
    await worker.env.STUDIO_DB.prepare(
      'UPDATE studioMusicJobs SET title = NULL, coverPrompt = NULL, coverRunId = NULL, coverRoute = NULL WHERE id = ?',
    )
      .bind(id)
      .run()
    expect((await draw(id)).status).toBe(202)
    expect((await rowOf(id))?.title).toBe('Slow Piano Over')
    expect((await draw('nothing')).status).toBe(404)
  })
})
