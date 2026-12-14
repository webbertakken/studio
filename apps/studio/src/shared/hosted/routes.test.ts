import { describe, expect, it } from 'vitest'
import { FLUX_3_PRICE_CHANGE, listedPriceMicroUsd, listedPriceUsd } from './prices'
import {
  hostedRouteOf,
  localModelOf,
  needsMask,
  PRODUCTION_ROUTES,
  productionRouteOf,
} from './routes'

describe('production routes', () => {
  it('runs both local Qwen-Image-Edit-2511 editors on the worker queue under their registry ids', () => {
    // 2511 removes by name too (RemovalModel.requiresObjectName), so it can fill the Remove role.
    expect(productionRouteOf('qwen-image-edit-2511')).toEqual({
      kind: 'local',
      registryModelId: 'qwen-image-edit-2511',
      modes: ['removal', 'edit'],
    })
    expect(productionRouteOf('qwen-image-edit-2511-lightning')).toEqual({
      kind: 'local',
      registryModelId: 'qwen-image-edit-2511-lightning',
      modes: ['edit'],
    })
  })

  it('changes and removes locally with Ideogram 4.6 dev, by name for a removal', () => {
    // It removes by name (RemovalModel.requiresObjectName), so it can fill the Remove role too.
    expect(productionRouteOf('ideogram-4.6-dev')).toEqual({
      kind: 'local',
      registryModelId: 'ideogram-4.6-dev',
      modes: ['removal', 'edit'],
    })
  })

  it('maps the local winners to their registry models', () => {
    expect(productionRouteOf('lama')).toEqual({
      kind: 'local',
      registryModelId: 'lama-removal',
      modes: ['removal'],
    })
    expect(productionRouteOf('flux2-klein-4b')).toMatchObject({
      kind: 'local',
      registryModelId: 'flux2-klein-4b-removal',
    })
  })

  it('generates pictures locally with Qwen-Image-2512', () => {
    expect(productionRouteOf('qwen-image-2512')).toEqual({
      kind: 'local',
      registryModelId: 'qwen-image-2512',
      modes: ['generate'],
    })
  })

  it('maps hosted models to their provider endpoints', () => {
    expect(productionRouteOf('flux-3')).toEqual({
      kind: 'hosted',
      provider: 'bfl',
      endpoint: 'flux-3-image',
      shape: 'boxRows',
      modes: ['removal', 'edit', 'generate'],
    })
    expect(productionRouteOf('gemini-nano-banana-2-1')).toMatchObject({
      provider: 'replicate',
      endpoint: 'google/nano-banana-2.1',
    })
  })

  it('routes GPT Image 2.5 Flare through Replicate for the modes it was measured on', () => {
    expect(productionRouteOf('gpt-image-2-5-flare')).toEqual({
      kind: 'hosted',
      provider: 'replicate',
      endpoint: 'openai/gpt-image-2.5-flare',
      shape: 'instruction',
      modes: ['removal', 'generate'],
    })
    expect(hostedRouteOf('gpt-image-2-5-flare', 'edit')).toBeNull()
  })

  it('routes Nano Banana 3 through Replicate for every mode, at its 1K price', () => {
    expect(productionRouteOf('gemini-nano-banana-3')).toEqual({
      kind: 'hosted',
      provider: 'replicate',
      endpoint: 'google/nano-banana-3',
      shape: 'instruction',
      modes: ['removal', 'edit', 'generate'],
    })
    expect(listedPriceUsd('gemini-nano-banana-3', 'generate', '2026-12-12T00:00:00.000Z')).toBe(
      0.0336,
    )
  })

  it('has no route for a model the studio cannot run', () => {
    expect(productionRouteOf('gpt-image-2')).toBeNull()
    expect(productionRouteOf('toString')).toBeNull()
  })

  it('names the registry model a local route runs, and none for a hosted or unknown one', () => {
    expect(localModelOf('z-image-turbo')).toBe('z-image-turbo-q4_k_m.gguf')
    expect(localModelOf('flux-3')).toBeNull()
    expect(localModelOf('no-such-model')).toBeNull()
    expect(localModelOf(null)).toBeNull()
  })

  it('finds a hosted route only for a mode it takes', () => {
    expect(hostedRouteOf('flux-erase', 'removal')?.endpoint).toBe('flux-tools/erase-v1')
    expect(hostedRouteOf('flux-erase', 'edit')).toBeNull()
    expect(hostedRouteOf('lama', 'removal')).toBeNull()
  })

  it('asks for the mask only on masked routes', () => {
    expect(needsMask(hostedRouteOf('flux-fill-pro', 'edit')!)).toBe(true)
    expect(needsMask(hostedRouteOf('flux-erase', 'removal')!)).toBe(true)
    expect(needsMask(hostedRouteOf('flux-3', 'edit')!)).toBe(false)
  })
})

describe('listed prices', () => {
  it('prices every hosted route in every mode it takes', () => {
    const at = '2026-10-07T12:00:00.000Z'
    for (const [modelId, route] of Object.entries(PRODUCTION_ROUTES)) {
      if (route.kind !== 'hosted') continue
      for (const mode of route.modes) {
        expect(listedPriceUsd(modelId, mode, at), `${modelId} ${mode}`).toBeGreaterThan(0)
      }
    }
  })

  it('doubles FLUX 3 at the end of its launch price', () => {
    expect(listedPriceUsd('flux-3', 'edit', '2026-10-08T14:59:59.999Z')).toBe(0.024)
    expect(listedPriceUsd('flux-3', 'edit', FLUX_3_PRICE_CHANGE)).toBe(0.048)
    expect(listedPriceMicroUsd('flux-3', 'removal', '2026-11-01T00:00:00.000Z')).toBe(48_000)
  })

  it('refuses to guess a price', () => {
    expect(() => listedPriceUsd('flux-erase', 'edit', '2026-10-07T00:00:00.000Z')).toThrow(
      'no listed price for flux-erase edit',
    )
    expect(() => listedPriceUsd('lama', 'removal', '2026-10-07T00:00:00.000Z')).toThrow(
      'no listed price for lama removal',
    )
  })
})
