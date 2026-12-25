import { AgentTokenStore } from '../../../server/auth/agentTokens'
import { issueAppToken } from '../../../server/auth/appTokens'
import { authSecret } from '../../../server/auth/authServer'
import { createStudioDatabase } from '../../../server/db/studioClient'
import { wavOf, webpOf } from '../../../server/test/mediaBytes'
import { sheetOf } from '../../../shared/audition/harbourLights.fixture'
import { PlayerUid, sha256Hex } from '../../../shared/kernel'
import { scopes } from '../../../shared/scopes'
import { type StudioWorker, TEST_ORIGIN } from '../../../test/worker/studioWorker'

/** Harbour Lights, a game that does not exist, brought to a studio under test. */

const AUDITION = '/api/v1/audition'

export const PICTURE = webpOf('a small ferry against a wooden quay')

const bearer = (key: string) => ({ authorization: `Bearer ${key}` })

const send = (body: unknown) => ({ body: JSON.stringify(body) })

const answered = async (response: Response, status: number): Promise<Response> => {
  if (response.status === status) return response
  throw new Error(`${response.status}, not ${status}: ${await response.text()}`)
}

const answerOf = async <Answer>(response: Response, status: number): Promise<Answer> =>
  (await answered(response, status)).json<Answer>()

/** What the game's own command sends: its sheet and where its files are. */
export const pushOf = async (change: object = {}) => ({
  sheet: sheetOf(change),
  files: { 'pictures/docks.webp': `${await sha256Hex(PICTURE)}.webp` },
})

/** An MP3 as short as one frame's head, told apart by its last byte. */
export const mp3Of = (last: number) =>
  new Uint8Array([0xff, 0xfb, 0x90, 0x00, ...Array.from({ length: 60 }, () => 0), last])

export const auditionOf = (studio: StudioWorker) => {
  const call = (path: string, init: Parameters<StudioWorker['request']>[1] = {}) =>
    studio.request(`${AUDITION}${path}`, init)

  const add = async (cookie: string) =>
    answerOf<{ game: { id: string }; key: string }>(
      await call('/games', { method: 'POST', cookie, ...send({ name: 'Harbour Lights' }) }),
      201,
    )

  const byKey = (key: string, method: string, path: string, body?: unknown) =>
    call(path, { method, headers: bearer(key), ...(body === undefined ? {} : send(body)) })

  const sendFile = (key: string, name: string, data: ArrayBuffer) =>
    call(`/push/files/${name}`, { method: 'PUT', headers: bearer(key), body: data })

  const push = async (key: string, change: object = {}) => {
    const body = await pushOf(change)
    for (const name of Object.values(body.files))
      await answered(await sendFile(key, name, PICTURE), 204)
    return answerOf<{ says: string[] }>(await byKey(key, 'POST', '/push', body), 200)
  }

  /** Files a sound at `place` of a moment, and answers its file. */
  const make = async (
    game: string,
    who: { cookie?: string; headers?: HeadersInit },
    {
      moment = 'boat.docks',
      place = 0,
      prompt = 'A wet rope thrown on planks.',
      sound = wavOf(`${moment} ${place}`),
    }: { moment?: string; place?: number; prompt?: string; sound?: ArrayBuffer } = {},
  ) => {
    const form = new FormData()
    const take = { moment, place, name: `Rope ${place}`, prompt, model: 'stable-audio-3-small-sfx' }
    form.set('take', JSON.stringify({ ...take, seed: place }))
    form.set('file', new File([sound], 'rope.wav'))
    const response = await call(`/games/${game}/takes`, { method: 'POST', ...who, body: form })
    return (await answerOf<{ file: string }>(response, 201)).file
  }

  const choose = (
    game: string,
    who: { cookie?: string; headers?: HeadersInit },
    moment: string,
    {
      files,
      settled = true,
      revision = 0,
      tuning = {},
    }: {
      files: string[]
      settled?: boolean
      revision?: number
      tuning?: { semitones?: number; stretch?: number; gain?: number }
    },
  ) =>
    call(`/games/${game}/sounds/${moment}`, {
      method: 'PUT',
      ...who,
      ...send({
        choice: {
          pool: files.map((take, index) => ({ id: take, take, name: `Rope ${index}`, ...tuning })),
          more: [],
          settled,
        },
        revision,
      }),
    })

  /** Files a song for a place, told apart by its last byte, and answers its file. */
  const compose = async (
    game: string,
    who: { cookie?: string; headers?: HeadersInit },
    {
      moment = 'harbour',
      last = 1,
      ...told
    }: { moment?: string; last?: number; title?: string } = {},
  ) => {
    const form = new FormData()
    const song = {
      moment,
      title: 'Rope and tide',
      about: '84 beats a minute',
      prompt: 'A slow accordion by the water.',
      model: 'ace-music-v1-flash',
      seed: 7,
      seconds: 120,
      level: -18.5,
      shape: Array.from({ length: 40 }, (_, index) => index),
      ...told,
    }
    form.set('song', JSON.stringify(song))
    form.set('file', new File([mp3Of(last)], 'tide.mp3'))
    return call(`/games/${game}/songs`, { method: 'POST', ...who, body: form })
  }

  return { call, add, byKey, sendFile, push, make, choose, compose, answerOf }
}

/** A person joins the team, and signs in. */
export const joinTeam = async (studio: StudioWorker, owner: string, email: string) => {
  await studio.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email, role: 'member' }),
  })
  const cookie = await studio.signIn(email)
  const { id } = await (await studio.request('/api/v1/me', { cookie })).json<{ id: string }>()
  return { cookie, id }
}

/** An agent that the person signed in under `cookie` approved. */
export const agentOf = async (studio: StudioWorker, cookie: string) => {
  const { id } = await (await studio.request('/api/v1/me', { cookie })).json<{ id: string }>()
  const uid = PlayerUid.parse(id)
  if (!uid.ok) throw new Error('no such person')
  const tokens = new AgentTokenStore(createStudioDatabase(studio.env.STUDIO_DB))
  const { grant } = await tokens.mint({ uid: uid.value, label: 'a tester' })
  return { headers: bearer(grant.accessToken) }
}

/** A connected app that `memberId` installed, and that acts for them with every scope there is. */
export const appFor = async (studio: StudioWorker, memberId: string) => {
  const database = studio.env.STUDIO_DB
  await database
    .prepare(
      `INSERT INTO connectedApp (id, origin, manifest, status, approvedScopes, addedBy, addedAt, readAt)
       VALUES ('lighthouse', 'https://lighthouse.test', '{}', 'approved', ?, ?, 0, 0)`,
    )
    .bind(JSON.stringify(scopes), memberId)
    .run()
  await database
    .prepare(
      `INSERT INTO appMember (appId, memberId, allowedBy, allowedAt, installedAt)
       VALUES ('lighthouse', ?, ?, 0, 1)`,
    )
    .bind(memberId, memberId)
    .run()
  const { token } = await issueAppToken(
    { rootSecret: authSecret(studio.env), issuer: TEST_ORIGIN },
    { appId: 'lighthouse', memberId, scopes: [...scopes] },
    new Date(),
  )
  return { headers: bearer(token) }
}
