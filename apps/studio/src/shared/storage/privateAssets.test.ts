import { describe, expect, it } from 'vitest'
import { gameRegistry } from '../games/index'
import { isPrivateAssetKey, isStudioSourceKey, PRIVATE_ASSET_POLICIES } from './privateAssets'

describe('isPrivateAssetKey', () => {
  it('keeps Find the Differences sources private', () => {
    expect(isPrivateAssetKey('findTheDifferences/original/set-1/latest.webp')).toBe(true)
    expect(isPrivateAssetKey('findTheDifferences/variant-left/set-1/v3.webp')).toBe(true)
    expect(isPrivateAssetKey('findTheDifferences/image/job-1/latest.webp')).toBe(true)
    expect(isPrivateAssetKey('findTheDifferences/leak-heat-left/set-1/latest.png')).toBe(true)
  })

  it('keeps player photo submissions private', () => {
    expect(isPrivateAssetKey('findTheDifferences/submissions/sub-1/latest.webp')).toBe(true)
  })

  it('keeps the model bench job pictures private', () => {
    expect(isPrivateAssetKey('_bench/image/bench-v1-r01-mug-0b7c/latest.webp')).toBe(true)
    expect(isPrivateAssetKey('_bench/image/bench-v1-r01-mug-0b7c/v1.webp')).toBe(true)
  })

  it('keeps Brainstorming pictures private (brainstorming.md, Pictures: Storage)', () => {
    expect(isPrivateAssetKey('brainstorm/image/pic-1/latest.webp')).toBe(true)
  })

  it('serves the served photos and every other game publicly', () => {
    expect(isPrivateAssetKey('findTheDifferences/served-left/set-1/latest.webp')).toBe(false)
    expect(isPrivateAssetKey('findTheDifferences/served-right/set-1/v2.webp')).toBe(false)
    expect(isPrivateAssetKey('bonaken/music/theme/latest.mp3')).toBe(false)
    expect(isPrivateAssetKey('')).toBe(false)
  })
})

describe('isStudioSourceKey', () => {
  it('reads every FTD source and every bench job picture through the authenticated route', () => {
    expect(isStudioSourceKey('findTheDifferences/original/set-1/latest.webp')).toBe(true)
    expect(isStudioSourceKey('findTheDifferences/served-left/set-1/latest.webp')).toBe(true)
    expect(isStudioSourceKey('_bench/image/bench-v1-r01-mug-0b7c/latest.webp')).toBe(true)
  })

  it("never reads a Brainstorming picture through a game source route: it is its owner's only", () => {
    expect(isStudioSourceKey('brainstorm/image/pic-1/latest.webp')).toBe(false)
  })

  it('reads no other game through it', () => {
    expect(isStudioSourceKey('bonaken/music/theme/latest.mp3')).toBe(false)
    expect(isStudioSourceKey('_verification/image/job-1/latest.webp')).toBe(false)
    expect(isStudioSourceKey('')).toBe(false)
  })
})

describe('PRIVATE_ASSET_POLICIES', () => {
  it("enforces every studio game's declared content-type policy", () => {
    for (const game of gameRegistry) {
      for (const type of game.contentTypes ?? []) {
        if (type.privateAssets) expect(PRIVATE_ASSET_POLICIES).toContain(type.privateAssets)
      }
    }
    expect(PRIVATE_ASSET_POLICIES.map((policy) => policy.keyPrefix)).toEqual([
      'findTheDifferences',
      'glimpse',
      '_bench',
      'brainstorm',
    ])
  })
})

describe("Glimpse's pictures", () => {
  it('are private, every one of them, and readable through the source route', () => {
    for (const key of [
      'glimpse/p-1/full.webp',
      'glimpse/p-1/tiles/tile-0.webp',
      'glimpse/p-1/source.png',
    ]) {
      expect(isPrivateAssetKey(key)).toBe(true)
      expect(isStudioSourceKey(key)).toBe(true)
    }
  })
})
