import { describe, expect, it } from 'vitest'
import { isPrivateAssetKey, PRIVATE_ASSET_POLICIES } from './privateAssets'

describe('isPrivateAssetKey', () => {
  it('keeps the model bench job pictures private', () => {
    expect(isPrivateAssetKey('_bench/image/bench-v1-r01-mug-0b7c/latest.webp')).toBe(true)
    expect(isPrivateAssetKey('_bench/image/bench-v1-r01-mug-0b7c/v1.webp')).toBe(true)
  })

  it('keeps Brainstorming pictures private (brainstorming.md, Pictures: Storage)', () => {
    expect(isPrivateAssetKey('brainstorm/image/pic-1/latest.webp')).toBe(true)
  })

  it('serves every other project publicly', () => {
    expect(isPrivateAssetKey('bonaken/music/theme/latest.mp3')).toBe(false)
    expect(isPrivateAssetKey('')).toBe(false)
  })
})

describe('PRIVATE_ASSET_POLICIES', () => {
  it('names the bench, Brainstorming, Audition, the games and both benchmarks', () => {
    expect(PRIVATE_ASSET_POLICIES.map((policy) => policy.keyPrefix)).toEqual([
      '_bench',
      'brainstorm',
      'audition',
      '_games',
      '_judge-benchmark',
      '_picture-benchmark',
    ])
  })
})
