// Rules: models-and-profiles.md, "Sound model": a sound varied from another sound of this studio.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Wav } from '../../../../shared/audition/ear/wav'
import { base64Of } from '../../../../shared/kernel'
import { SOUND_MODEL_ID, SoundLimits } from '../../../../shared/types/sound'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'

let worker: StudioWorker
let cookie: string

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

const post = (path: string, body: object) =>
  worker.request(`/api/v1/sfx/${path}`, { method: 'POST', cookie, body: JSON.stringify(body) })

const generate = (body: object) =>
  post('generate', { project: 'harbour', prompt: 'a rope lands', model: SOUND_MODEL_ID, ...body })

const idOf = async (response: Response) => {
  expect(response.status).toBe(202)
  return (await response.json<{ id: string }>()).id
}

const queuedTask = async (id: string): Promise<Record<string, unknown>> => {
  const row = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
    .bind(id)
    .first<{ task: string }>()
  return JSON.parse(row!.task) as Record<string, unknown>
}

/** The take is over, so that the next one may be asked for. */
const endTake = (id: string) =>
  worker.env.STUDIO_DB.prepare("UPDATE graphicsJobs SET status = 'failed' WHERE id = ?")
    .bind(id)
    .run()

/** A WAV of `length` bytes, its header's 44 among them. */
const wav = (length: number) =>
  Wav.write({
    rate: 44_100,
    samples: Float32Array.from({ length: (length - 44) / 2 }, (_, at) => Math.sin(at)),
  })
const inline = (bytes: Uint8Array) => `data:audio/wav;base64,${base64Of(bytes)}`

describe('a start sound that comes with the request', () => {
  it('is kept for its worker alone, at an address nobody else is told', async () => {
    const bytes = wav(2000)
    const id = await idOf(await generate({ initAudioUrl: inline(bytes), denoise: 0.1 }))
    const { pathname } = new URL(String((await queuedTask(id))['initAudioUrl']))
    expect(pathname).toMatch(new RegExp(`/run-input/${id}/sound-[0-9a-f]{32}$`))

    const forWorker = await worker.request(pathname)
    expect(forWorker.headers.get('content-type')).toBe('audio/wav')
    expect(new Uint8Array(await forWorker.arrayBuffer())).toEqual(bytes)

    const jobs = await worker.request('/api/v1/sfx/jobs', { cookie })
    expect(await jobs.text()).not.toContain('run-input')
    expect((await worker.request(pathname.slice(0, -33))).status).toBe(404)
  })

  it('is varied again on a reroll', async () => {
    const id = await idOf(await generate({ initAudioUrl: inline(wav(400)), denoise: 0.1 }))
    const first = (await queuedTask(id))['initAudioUrl']
    await endTake(id)
    await idOf(await post(`jobs/${id}/regenerate`, {}))
    expect((await queuedTask(id))['initAudioUrl']).toBe(first)
  })

  it.each([
    ['one that is no WAV', inline(new Uint8Array(400))],
    ['one that cannot be read', 'data:audio/wav;base64,*'],
    ['another kind of file', 'data:audio/mpeg;base64,SUQz'],
    ['one that is too large', inline(wav(SoundLimits.maxStartBytes + 2))],
  ])('is refused as %s', async (_, initAudioUrl) => {
    const response = await generate({ initAudioUrl })
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toContain('WAV')
  })
})

describe('a sound varied from a start sound', () => {
  it('queues the start sound by its absolute address, and how far to go from it', async () => {
    const start = '/api/v1/assets/harbour/sound/rope.v1.wav'
    const task = await queuedTask(
      await idOf(await generate({ initAudioUrl: start, denoise: 0.2, duration: 0.4 })),
    )
    expect(new URL(String(task['initAudioUrl'])).pathname).toBe(start)
    expect(task).toMatchObject({ kind: 'sound', seconds: 0.4, denoise: 0.2 })
  })

  it('leaves how far to the worker when nobody says', async () => {
    const task = await queuedTask(await idOf(await generate({ initAudioUrl: '/a.wav' })))
    expect(task).not.toHaveProperty('denoise')
  })

  it('queues neither for a sound made from the words alone', async () => {
    const task = await queuedTask(await idOf(await generate({})))
    expect(task).not.toHaveProperty('initAudioUrl')
    expect(task).not.toHaveProperty('denoise')
  })

  it('varies the same sound as far on a reroll, until the reroll names another', async () => {
    const id = await idOf(await generate({ initAudioUrl: '/a.wav', denoise: 0.3 }))
    await endTake(id)
    await idOf(await post(`jobs/${id}/regenerate`, {}))
    const again = await queuedTask(id)
    expect(new URL(String(again['initAudioUrl'])).pathname).toBe('/a.wav')
    expect(again['denoise']).toBe(0.3)

    await endTake(id)
    await idOf(await post(`jobs/${id}/regenerate`, { initAudioUrl: '/b.wav' }))
    const other = await queuedTask(id)
    expect(new URL(String(other['initAudioUrl'])).pathname).toBe('/b.wav')
    expect(other).not.toHaveProperty('denoise')
  })

  it.each([
    [
      'a sound of another place',
      { initAudioUrl: 'https://elsewhere.example/a.wav' },
      'this studio',
    ],
    ['nothing changed', { initAudioUrl: '/a.wav', denoise: 0 }, 'above 0 and at most 1'],
    ['how far without a sound', { denoise: 0.5 }, 'give initAudioUrl'],
    ['a sound for ElevenLabs', { initAudioUrl: '/a.wav', model: 'elevenlabs' }, ''],
  ])('refuses %s', async (_, body, says) => {
    const response = await generate(body)
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toContain(says)
  })
})
