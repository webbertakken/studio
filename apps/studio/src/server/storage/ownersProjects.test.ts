// Rules: public-api.md, The owner's projects: what lies in a project whose name ends in `-audition` is read by the
// studio's owner in person alone. The routes, D1 and the storage are the real ones.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agentOf, joinTeam } from '../../modules/audition/server/auditionGame.fixture'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'
import { OwnersProjects } from './ownersProjects'

type Who = { readonly cookie?: string; readonly headers?: Record<string, string> }

const PROJECT = 'harbour-lights-audition'
const WORDS = 'a rope that creaks on a bollard'
const KEY = { sound: `${PROJECT}/sound/rope/v1.wav`, song: `${PROJECT}/music/shanty/v1.mp3` }

let studio: StudioWorker
let owner: Who
let agent: Who
let friend: Who

const run = (sql: string, ...values: unknown[]) =>
  studio.env.STUDIO_DB.prepare(sql)
    .bind(...values)
    .run()

const ask = (path: string, who: Who = {}, init: RequestInit = {}) =>
  studio.request(`/api/v1${path}`, { ...init, ...who })

const send = (path: string, who: Who, body: object) =>
  ask(path, who, { method: 'POST', body: JSON.stringify(body) })

beforeAll(async () => {
  studio = await startStudioWorker()
  const cookie = await studio.signIn(OWNER_EMAIL)
  owner = { cookie }
  agent = await agentOf(studio, cookie)
  const { cookie: friendCookie, id: friendId } = await joinTeam(
    studio,
    cookie,
    'friend@studio.test',
  )
  friend = { cookie: friendCookie }
  const at = '2026-12-20 10:07:00'
  // The friend made these: whoever queued them, they are the owner's to read.
  await run(
    `INSERT INTO studioSfxJobs (id, game, prompt, status, assetKey, createdBy, createdAt, updatedAt, model)
     VALUES ('rope', ?, ?, 'done', ?, ?, ?, ?, 'stable-audio-3-small-sfx')`,
    PROJECT,
    WORDS,
    KEY.sound,
    friendId,
    at,
    at,
  )
  await run(
    `INSERT INTO studioMusicJobs (id, game, prompt, title, status, assetKey, createdBy, createdAt, updatedAt)
     VALUES ('shanty', ?, ?, 'Shanty', 'done', ?, ?, ?, ?)`,
    PROJECT,
    WORDS,
    KEY.song,
    friendId,
    at,
    at,
  )
  // One the sound's record stands for, one an agent queued, and one that waits.
  for (const [id, status, ext] of [
    ['rope', 'done', 'wav'],
    ['gull', 'done', 'wav'],
    ['tide', 'queued', null],
    ['reef', 'failed', null],
  ] as const) {
    await run(
      `INSERT INTO graphicsJobs (id, gameId, kind, status, prompt, model, resultExt, completedAt, updatedAt)
       VALUES (?, ?, 'sound', ?, ?, 'stable-audio-3-small-sfx', ?, ?, ?)`,
      id,
      PROJECT,
      status,
      WORDS,
      ext,
      at,
      at,
    )
  }
  for (const key of [...Object.values(KEY), `${PROJECT}/sound/gull/latest.wav`])
    await studio.env.STUDIO_ASSETS.put(key, 'bytes', { httpMetadata: { contentType: 'audio/wav' } })
  await studio.env.STUDIO_ASSETS.put(
    `${PROJECT}/sound/gull/_meta.json`,
    JSON.stringify({ currentVersion: 1, versions: [] }),
  )
})

afterAll(() => studio.dispose())

const everyone = () => ({ owner, agent, friend })

/** What `of` reads for the owner, their agent and a member. */
const forEach = async <T>(of: (who: Who) => Promise<T>) => {
  const { owner: first, agent: second, friend: third } = everyone()
  return { owner: await of(first), agent: await of(second), friend: await of(third) }
}

const statusesOf = (path: string) => forEach(async (who) => (await ask(path, who)).status)
const ONLY_THE_OWNER = { owner: 200, agent: 404, friend: 404 }

describe('a project whose name ends in -audition', () => {
  it('is one by its ending alone', () => {
    expect(OwnersProjects.has(PROJECT)).toBe(true)
    for (const other of ['audition', 'harbour-lights', '-auditions', 'an-audition-hall'])
      expect(OwnersProjects.has(other)).toBe(false)
  })

  it('stands in the Library for the studio’s owner in person alone', async () => {
    const found = await forEach(async (who) => {
      const words = encodeURIComponent(WORDS)
      const items = await ask(`/library/items?words=${words}`, who)
      const all = await ask('/library/items', who)
      const bursts = await (await ask('/library/bursts', who)).text()
      const { items: said } = await items.json<{ items: { id: string }[] }>()
      expect(bursts.includes(WORDS)).toBe((await all.text()).includes(WORDS))
      return said.map(({ id }) => id).toSorted()
    })
    expect(found).toEqual({
      owner: ['run.gull', 'song.shanty', 'sound.rope'],
      agent: [],
      friend: [],
    })
    for (const id of found.owner)
      expect(await statusesOf(`/library/items/${id}/file`)).toEqual(ONLY_THE_OWNER)
  })

  it('has its sounds and songs listed, opened and made again by the owner alone', async () => {
    for (const [module, id] of [
      ['sfx', 'rope'],
      ['music', 'shanty'],
    ] as const) {
      const listed = await forEach(async (who) => {
        const { jobs } = await (
          await ask(`/${module}/jobs?project=${PROJECT}`, who)
        ).json<{ jobs: { id: string }[] }>()
        return jobs.map((job) => job.id)
      })
      expect(listed).toEqual({ owner: [id], agent: [], friend: [] })
      expect(await statusesOf(`/${module}/jobs/${id}`)).toEqual(ONLY_THE_OWNER)
    }
    expect((await send('/sfx/jobs/rope/regenerate', friend, {})).status).toBe(404)
  })

  it('has its jobs, their words and files in the queue for the owner alone', async () => {
    const listed = await forEach(async (who) => {
      const text = await (await ask(`/generation/jobs/all?project=${PROJECT}`, who)).text()
      const { jobs } = JSON.parse(text) as { jobs: { id: string; isPrivate?: boolean }[] }
      expect(text.includes(WORDS)).toBe(who === owner)
      return jobs.map(({ id, isPrivate }) => (isPrivate ? 'private' : id)).toSorted()
    })
    expect(listed).toEqual({
      owner: ['gull', 'reef', 'rope', 'tide'],
      agent: ['private'],
      friend: ['private'],
    })
    expect(await statusesOf('/generation/jobs/gull')).toEqual(ONLY_THE_OWNER)
    const runOf = (id: string) =>
      forEach(async (who) => (await ask(`/generation/runs/${id}?route=local`, who)).text())
    const [run, unknownRun] = await Promise.all([runOf('gull'), runOf('no-such-run')])
    expect(run).toEqual({ ...unknownRun, owner: run.owner })
    expect(run.owner).not.toBe(unknownRun.owner)
    expect(await statusesOf(`/generation/assets/${PROJECT}/sound/gull/versions`)).toEqual(
      ONLY_THE_OWNER,
    )
    expect((await send('/generation/jobs/reef/retry', friend, {})).status).toBe(404)
    const cancelled = await send('/generation/jobs/tide/cancel', friend, {})
    expect(await cancelled.json()).toEqual({ status: 'unchanged' })
  })

  it('has no file at an open address, not even for whoever knows it', async () => {
    for (const [module, key] of [
      ['sfx', KEY.sound],
      ['music', KEY.song],
      ['generation', `${PROJECT}/sound/gull/latest.wav`],
    ] as const)
      expect((await ask(`/${module}/assets/${key}`)).status).toBe(404)
  })

  it('takes nothing new from anybody else, and says why', async () => {
    const form = new FormData()
    form.set('run', JSON.stringify({ role: 'generate', project: PROJECT, prompt: WORDS }))
    const task = { kind: 'sound', prompt: WORDS, seconds: 1, seed: 1 }
    const refused = [
      await send('/sfx/generate', friend, { project: PROJECT, prompt: WORDS }),
      await send('/music/generate', friend, { project: PROJECT, prompt: WORDS }),
      await send('/generation/jobs/create', friend, {
        projectId: PROJECT,
        model: 'stable-audio-3-small-sfx',
        task,
      }),
      await ask('/generation/runs', friend, { method: 'POST', body: form }),
    ]
    for (const answer of refused) {
      expect(answer.status).toBe(403)
      expect(await answer.json()).toMatchObject({ code: 'owner_only' })
    }
  })
})
