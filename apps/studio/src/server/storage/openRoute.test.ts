// Rules: public-api.md (Asset reads): the open download serves a finished asset's file of a project that is not
// private, and nothing else that lies in the bucket.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'

const RUN = '0b8f5d2e-3a58-4c55-9d0e-3f5b1c0a7e11'
const MODEL = `__prototype__/mesh/${RUN}`

const OPEN = [
  `${MODEL}/latest.glb`,
  `${MODEL}/v1.glb`,
  `__prototype__/image/${RUN}/latest.webp`,
  'poker/music/theme.v2/v12.mp3',
]

/** What else lies in the bucket, today or later. */
const CLOSED = [
  `__prototype__/run-inputs/${RUN}-picture`,
  `__prototype__/run-inputs/${RUN}-mask`,
  `${MODEL}/_meta.json`,
  `${MODEL}/poster-${RUN}.webp`,
  `${MODEL}/notes.txt`,
  `${MODEL}/v0.glb`,
  `${MODEL}/latest`,
  `${MODEL}/parts/latest.glb`,
  '__prototype__/latest.png',
  'probe.bin',
  '_bench/image/case/latest.webp',
  'brainstorm/image/idea/latest.webp',
  'brainstorm/image/idea/v1.webp',
  `audition/${RUN}/${'a1'.repeat(32)}.wav`,
  'audition/sound/rope/latest.wav',
]

let worker: StudioWorker

beforeAll(async () => {
  worker = await startStudioWorker()
  for (const key of [...OPEN, ...CLOSED]) await worker.env.STUDIO_ASSETS.put(key, `bytes of ${key}`)
})

afterAll(() => worker.dispose())

describe.each(['generation', 'music', 'sfx'])('the open download of %s', (module) => {
  const ask = (path: string, init?: RequestInit) =>
    worker.request(`/api/v1/${module}/assets/${path}`, init)

  it.each(OPEN)('serves the finished file %s', async (key) => {
    const response = await ask(key)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(`bytes of ${key}`)
  })

  it.each(CLOSED)('refuses %s as if it were not there', async (key) => {
    const missing = await ask(`poker/image/missing/latest.webp`)
    const response = await ask(key)
    expect(response.status).toBe(404)
    expect(await response.text()).toBe(await missing.text())
    const part = await ask(key, { headers: { range: 'bytes=0-3' } })
    expect(part.status).toBe(404)
    expect((await ask(key, { method: 'HEAD' })).status).toBe(404)
  })

  it.each([
    `__prototype__/run%2Dinputs/${RUN}-picture`,
    `__prototype__%2Frun-inputs%2F${RUN}-picture`,
    `__prototype__%252Frun-inputs%252F${RUN}-picture`,
    `/__prototype__/run-inputs/${RUN}-picture`,
    `__prototype__//run-inputs/${RUN}-picture`,
    `${MODEL}/../../run-inputs/${RUN}-picture`,
    `${MODEL}/%2e%2e/%2e%2e/run-inputs/${RUN}-picture`,
    `${MODEL}/..%2F..%2Frun-inputs%2F${RUN}-picture`,
    `__prototype__/./run-inputs/${RUN}-picture`,
    `${MODEL}/%5Fmeta.json`,
    'brainstor%6D/image/idea/latest.webp',
    '%62rainstorm/image/idea/v1.webp',
    'brainstorm%2Fimage/idea/x/latest.webp',
    '/brainstorm/image/idea/latest.webp',
  ])('refuses a private file asked for as %s', async (path) => {
    expect((await ask(path)).status).toBe(404)
  })
})
