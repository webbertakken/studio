// Rules: public-api.md (Asset reads).
import { afterEach, describe, expect, it } from 'vitest'
import { BRAINSTORM_GAME_ID } from '../../shared/brainstorm/limits'
import { type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'

const ASSETS = '/api/v1/generation/assets'
const PICTURE_KEY = 'adhoc/image/0b8f5d2e-job/latest.png'

let worker: StudioWorker | undefined

afterEach(async () => {
  await worker?.dispose()
  worker = undefined
})

const started = async () => {
  worker = await startStudioWorker()
  await worker.env.STUDIO_ASSETS.put(PICTURE_KEY, new Uint8Array([137, 80, 78, 71]), {
    httpMetadata: { contentType: 'image/png' },
  })
  await worker.env.STUDIO_ASSETS.put(`${BRAINSTORM_GAME_ID}/picture/idea/latest.png`, 'secret')
  return worker
}

describe('asset reads', () => {
  it('serves a download by its key alone, as a released worker fetches a job input', async () => {
    const studio = await started()
    const response = await studio.request(`${ASSETS}/${PICTURE_KEY}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
  })

  it('never serves a key under a private-asset policy through the download', async () => {
    const studio = await started()
    const response = await studio.request(`${ASSETS}/${BRAINSTORM_GAME_ID}/picture/idea/latest.png`)
    expect(response.status).toBe(404)
  })

  it('asks for a caller before it lists an asset versions', async () => {
    const studio = await started()
    const response = await studio.request(`${ASSETS}/adhoc/image/0b8f5d2e-job/versions`)
    expect(response.status).toBe(401)
  })
})
