import { describe, expect, it, vi } from 'vitest'
import { anyInstanceOf } from '../../shared/kernel/testing'
import { putLatestAsset } from './putLatestAsset'

describe('putLatestAsset', () => {
  it('writes the latest object only, once (asset-storage.md, Unversioned games)', async () => {
    const put = vi.fn(async () => ({}))
    const key = await putLatestAsset({ put } as unknown as R2Bucket, {
      game: 'brainstorm',
      type: 'image',
      name: 'p1',
      data: new Uint8Array([1]).buffer,
      contentType: 'image/webp',
      ext: 'webp',
    })
    expect(key).toBe('brainstorm/image/p1/latest.webp')
    expect(put).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledWith(
      'brainstorm/image/p1/latest.webp',
      anyInstanceOf(ArrayBuffer),
      {
        httpMetadata: { contentType: 'image/webp' },
      },
    )
  })

  it('tries a transient R2 failure again', async () => {
    const put = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('put: We encountered an internal error. Please try again. (10001)'),
      )
      .mockResolvedValueOnce({})
    await putLatestAsset({ put } as unknown as R2Bucket, {
      game: 'brainstorm',
      type: 'image',
      name: 'p1',
      data: new ArrayBuffer(1),
      contentType: 'image/webp',
      ext: 'webp',
    })
    expect(put).toHaveBeenCalledTimes(2)
  })
})
