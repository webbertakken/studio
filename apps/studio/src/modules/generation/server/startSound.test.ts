// Rules: generation-queue.md (Run inputs) and models-and-profiles.md ("A varied sound"): a sound that comes with a job
// is kept for its worker alone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Wav } from '../../../shared/audition/ear/wav'
import { base64Of } from '../../../shared/kernel'
import { SOUND_MODEL_ID } from '../../../shared/types/sound'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'

let worker: StudioWorker
let cookie: string

beforeAll(async () => {
  worker = await startStudioWorker()
  cookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

const create = (initAudioUrl: string) =>
  worker.request('/api/v1/generation/jobs/create', {
    method: 'POST',
    cookie,
    body: JSON.stringify({
      projectId: 'harbour',
      model: SOUND_MODEL_ID,
      task: { kind: 'sound', prompt: 'a rope lands', ext: 'wav', initAudioUrl, denoise: 0.2 },
    }),
  })

const wav = (rate: number) => Wav.write({ rate, samples: new Float32Array(100) })
const inline = (bytes: Uint8Array) => `data:audio/wav;base64,${base64Of(bytes)}`

describe('a queued sound that varies another', () => {
  it('keeps the sound that came with it, and tells its address to its worker alone', async () => {
    const bytes = wav(44_100)
    const created = await create(inline(bytes))
    expect(created.status).toBe(201)
    const { id } = await created.json<{ id: string }>()

    const row = await worker.env.STUDIO_DB.prepare('SELECT task FROM graphicsJobs WHERE id = ?')
      .bind(id)
      .first<{ task: string }>()
    const { initAudioUrl } = JSON.parse(row!.task) as { initAudioUrl: string }
    const { pathname } = new URL(initAudioUrl)
    expect(pathname).toContain(`/run-input/${id}/sound-`)
    const forWorker = await worker.request(pathname)
    expect(new Uint8Array(await forWorker.arrayBuffer())).toEqual(bytes)

    const told = await worker.request(`/api/v1/generation/jobs/${id}`, { cookie })
    expect(await told.text()).not.toContain('run-input')
  })

  it.each([
    ['is no WAV', 'data:audio/wav;base64,AAAA', 'WAV'],
    ['only looks like one', inline(new TextEncoder().encode('RIFF....WAVE and no more')), 'WAV'],
    ['says what no recording has', inline(wav(2_000_000_000)), 'samples a second'],
  ])('is refused when what came with it %s', async (_what, address, why) => {
    const response = await create(address)
    expect(response.status).toBe(400)
    expect(await response.text()).toContain(why)
  })
})
