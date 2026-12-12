import { describe, expect, it } from 'vitest'
import type { HostedCall } from '../../../shared/hosted/calls'
import type { uploadAsset } from '../../../shared/storage'
import { createHostedResultStore, HOSTED_RESULT_WEBP_QUALITY, splitAssetName } from './resultStore'

const call = { provider: 'bfl', assetName: 'findTheDifferences/image/job-1' } as HostedCall

describe('splitAssetName', () => {
  it('splits game, type and name', () => {
    expect(splitAssetName('findTheDifferences/image/job-1')).toEqual({
      game: 'findTheDifferences',
      type: 'image',
      name: 'job-1',
    })
    expect(splitAssetName('a/b/type/name')).toEqual({ game: 'a/b', type: 'type', name: 'name' })
  })

  it('refuses a name without its three parts', () => {
    expect(() => splitAssetName('image/job-1')).toThrow('is not {game}/{type}/{name}')
  })
})

describe('createHostedResultStore', () => {
  it('re-encodes the picture as WebP and stores it where a local result lands', async () => {
    const uploads: Array<Parameters<typeof uploadAsset>[1]> = []
    const upload = (async (_bucket, params) => {
      uploads.push(params)
      return { version: 1, versionedKey: 'findTheDifferences/image/job-1/v1.webp', latestKey: 'x' }
    }) as typeof uploadAsset
    const qualities: number[] = []
    const store = createHostedResultStore(
      {} as R2Bucket,
      {
        decode: async () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
        encode: async (_picture, quality) => {
          qualities.push(quality)
          return new Uint8Array([82, 73, 70, 70])
        },
      },
      upload,
    )

    const key = await store(call, new Uint8Array([0x89, 0x50]))

    expect(key).toBe('findTheDifferences/image/job-1/v1.webp')
    expect(qualities).toEqual([HOSTED_RESULT_WEBP_QUALITY])
    expect(uploads[0]).toMatchObject({
      game: 'findTheDifferences',
      type: 'image',
      name: 'job-1',
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: 'hosted:bfl',
    })
    expect(new Uint8Array(uploads[0]?.data as ArrayBuffer)).toEqual(
      new Uint8Array([82, 73, 70, 70]),
    )
  })

  it('fails when the picture cannot be decoded', async () => {
    const store = createHostedResultStore({} as R2Bucket, {
      decode: async () => {
        throw new Error('unsupported picture format')
      },
      encode: async () => new Uint8Array(),
    })

    await expect(store(call, new Uint8Array([1]))).rejects.toThrow('unsupported picture format')
  })
})
