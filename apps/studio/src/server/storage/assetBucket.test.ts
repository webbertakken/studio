import { describe, expect, it } from 'vitest'
import { BRAINSTORM_GAME_ID } from '../../shared/brainstorm/limits'
import { assetBucketOf } from './assetBucket'

const STUDIO_ASSETS = { name: 'minis-studio-assets' } as never as R2Bucket
const BRAINSTORM_PICTURES = { name: 'minis-studio-brainstorm' } as never as R2Bucket
const env = { STUDIO_ASSETS, BRAINSTORM_PICTURES }

describe('assetBucketOf (asset-storage.md, Unversioned games)', () => {
  it('stores Brainstorming pictures in their own bucket in western Europe', () => {
    expect(assetBucketOf(env, BRAINSTORM_GAME_ID)).toBe(BRAINSTORM_PICTURES)
  })

  it('stores every other game in the studio assets bucket', () => {
    expect(assetBucketOf(env, 'glimpse')).toBe(STUDIO_ASSETS)
    expect(assetBucketOf(env, '_verification')).toBe(STUDIO_ASSETS)
  })
})
