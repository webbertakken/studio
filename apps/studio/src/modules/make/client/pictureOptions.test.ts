// Rules: models-and-profiles.md ("Parameters"); information-architecture.md (Make).
import { describe, expect, it, vi } from 'vitest'
import { pictureParameters } from '../../../test/pictureParameters'
import { loadPictureParameters } from './pictureOptions'

describe('loadPictureParameters', () => {
  it("reads each local role model's parameters once, and leaves out hosted ones and ones that fail", async () => {
    const load = vi.fn(async (registryModelId: string) =>
      registryModelId === 'z-image-turbo-q4_k_m.gguf'
        ? {
            ok: true as const,
            value: {
              modelId: registryModelId,
              own: 'mine' as const,
              parameters: pictureParameters(),
            },
          }
        : {
            ok: false as const,
            status: 404,
            error: { error: `${registryModelId} is no model`, code: 'refused' as const },
          },
    )
    const byModel = await loadPictureParameters(
      { generate: 'z-image-turbo', change: 'flux-3', remove: 'lama' },
      load,
    )
    expect(Object.keys(byModel)).toEqual(['z-image-turbo-q4_k_m.gguf'])
    expect(load.mock.calls.map(([id]) => id)).toEqual(['z-image-turbo-q4_k_m.gguf', 'lama-removal'])
  })
})
