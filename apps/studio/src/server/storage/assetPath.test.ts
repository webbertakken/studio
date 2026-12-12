import { describe, it, expect } from 'vitest'
import { buildVersionedKey, buildLatestKey, buildMetaKey, getAssetPrefix } from './assetPath'

describe('assetPath', () => {
  describe('buildVersionedKey', () => {
    it('builds a versioned key for an image asset', () => {
      expect(buildVersionedKey('game-of-elements', 'creatures', 'golem-stone', 1, 'webp')).toBe(
        'game-of-elements/creatures/golem-stone/v1.webp',
      )
    })

    it('builds a versioned key for a music asset', () => {
      expect(buildVersionedKey('game-of-elements', 'music', 'battle-theme', 3, 'mp3')).toBe(
        'game-of-elements/music/battle-theme/v3.mp3',
      )
    })

    it('builds a versioned key for an sfx asset', () => {
      expect(buildVersionedKey('word-chain', 'sfx', 'correct-answer', 1, 'mp3')).toBe(
        'word-chain/sfx/correct-answer/v1.mp3',
      )
    })
  })

  describe('buildLatestKey', () => {
    it('builds a latest key for an image', () => {
      expect(buildLatestKey('game-of-elements', 'creatures', 'golem-stone', 'webp')).toBe(
        'game-of-elements/creatures/golem-stone/latest.webp',
      )
    })

    it('builds a latest key for music', () => {
      expect(buildLatestKey('game-of-elements', 'music', 'battle-theme', 'mp3')).toBe(
        'game-of-elements/music/battle-theme/latest.mp3',
      )
    })
  })

  describe('buildMetaKey', () => {
    it('builds a meta key for an asset directory', () => {
      expect(buildMetaKey('game-of-elements', 'creatures', 'golem-stone')).toBe(
        'game-of-elements/creatures/golem-stone/_meta.json',
      )
    })
  })

  describe('getAssetPrefix', () => {
    it('builds the prefix for listing objects in an asset directory', () => {
      expect(getAssetPrefix('game-of-elements', 'creatures', 'golem-stone')).toBe(
        'game-of-elements/creatures/golem-stone/',
      )
    })
  })
})
