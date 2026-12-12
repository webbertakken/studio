/**
 * Behaviour-level tests for the image task builder.
 *
 * Locks down the manifest-default plumbing: negative prompt is
 * propagated, init image URL is built only when `initImageAsset` is
 * present, denoise is included only alongside an init image.  Pure
 * function, no D1 / no env bindings.
 */
import { describe, expect, it } from 'vitest'
import type { GraphicsJob } from '../../../shared/games/types'
import { buildImageTask, buildImageTaskJson, buildPublicLatestUrl } from './imageTaskBuilder'

const REQ = 'https://studio.minis.gg/graphics/api/jobs/promote'

function makeJob(overrides: Partial<GraphicsJob> = {}): GraphicsJob {
  return {
    id: 't2-koi-ice',
    name: 'Frostfin',
    categories: { tier: 'T2', creature: 'koi', element: 'ice' },
    assetName: 'game-of-elements/creatures/t2-koi-ice',
    ext: 'webp',
    defaultModel: 'flux1-dev',
    defaultWidth: 768,
    defaultHeight: 512,
    vramGbEstimate: 12,
    status: 'pending',
    attempts: 0,
    ...overrides,
  }
}

describe('buildPublicLatestUrl', () => {
  it('builds an absolute URL against the request origin', () => {
    expect(
      buildPublicLatestUrl(
        'https://studio.minis.gg/graphics/api/jobs/promote',
        'game-of-elements/creatures/t2-koi-ice',
        'webp',
      ),
    ).toBe(
      'https://studio.minis.gg/graphics/api/assets/game-of-elements/creatures/t2-koi-ice/latest.webp',
    )
  })

  it('preserves port + scheme when present', () => {
    expect(buildPublicLatestUrl('http://localhost:8787/graphics/api/jobs', 'g/x/y', 'png')).toBe(
      'http://localhost:8787/graphics/api/assets/g/x/y/latest.png',
    )
  })
})

describe('buildImageTask', () => {
  it('sets kind+prompt+ext+width+height from the job manifest', () => {
    const task = buildImageTask(makeJob(), 'a stone golem', REQ)
    expect(task).toEqual({
      kind: 'image',
      prompt: 'a stone golem',
      width: 768,
      height: 512,
      ext: 'webp',
    })
  })

  it('falls back to 1024×1024 when the manifest omits dimensions', () => {
    const task = buildImageTask(
      makeJob({ defaultWidth: undefined, defaultHeight: undefined }),
      'x',
      REQ,
    )
    expect(task.width).toBe(1024)
    expect(task.height).toBe(1024)
  })

  it('threads the manifest-level negative prompt through', () => {
    const task = buildImageTask(
      makeJob({ defaultNegativePrompt: 'text, watermark, low quality' }),
      'x',
      REQ,
    )
    expect(task.negativePrompt).toBe('text, watermark, low quality')
  })

  it('omits negativePrompt when the manifest leaves it empty', () => {
    const task = buildImageTask(makeJob({ defaultNegativePrompt: '' }), 'x', REQ)
    expect(task.negativePrompt).toBeUndefined()
  })

  it('omits negativePrompt when the manifest does not set it', () => {
    const task = buildImageTask(makeJob(), 'x', REQ)
    expect(task.negativePrompt).toBeUndefined()
  })

  it('builds an init image URL for i2i jobs', () => {
    const task = buildImageTask(
      makeJob({
        id: 't3-koi-ice-iceberg',
        initImageAsset: 'game-of-elements/creatures/t2-koi-ice',
        defaultDenoise: 0.55,
      }),
      'a frozen koi rising from the ice',
      REQ,
    )
    expect(task.initImageUrl).toBe(
      'https://studio.minis.gg/graphics/api/assets/game-of-elements/creatures/t2-koi-ice/latest.webp',
    )
    expect(task.denoise).toBe(0.55)
  })

  it('omits initImageUrl + denoise for plain t2i jobs', () => {
    const task = buildImageTask(makeJob(), 'a fox', REQ)
    expect(task.initImageUrl).toBeUndefined()
    expect(task.denoise).toBeUndefined()
  })

  it('includes initImageUrl but omits denoise when denoise is not set', () => {
    const task = buildImageTask(
      makeJob({
        id: 't3-x',
        initImageAsset: 'g/x/y',
        defaultDenoise: undefined,
      }),
      'x',
      REQ,
    )
    expect(task.initImageUrl).toBeDefined()
    expect(task.denoise).toBeUndefined()
  })

  it('combines negativePrompt + initImageUrl + denoise on a fully-configured i2i job', () => {
    const task = buildImageTask(
      makeJob({
        id: 't3-koi-ice-iceberg',
        initImageAsset: 'g/c/base',
        defaultDenoise: 0.55,
        defaultNegativePrompt: 'text, watermark',
      }),
      'x',
      REQ,
    )
    expect(task).toMatchObject({
      kind: 'image',
      prompt: 'x',
      negativePrompt: 'text, watermark',
      initImageUrl: 'https://studio.minis.gg/graphics/api/assets/g/c/base/latest.webp',
      denoise: 0.55,
    })
  })
})

describe('buildImageTaskJson', () => {
  it('returns the JSON-stringified equivalent of buildImageTask', () => {
    const job = makeJob({ defaultNegativePrompt: 'low quality' })
    expect(buildImageTaskJson(job, 'x', REQ)).toBe(JSON.stringify(buildImageTask(job, 'x', REQ)))
  })
})
