import { describe, expect, it } from 'vitest'
import { versionedAssetPath } from './versionedAssetPath'

describe('versionedAssetPath', () => {
  it('appends a ?v= cache-buster to a latest alias path', () => {
    expect(
      versionedAssetPath('/api/v1/generation/assets/ftd/variant-left/ps-1/latest.webp', 3),
    ).toBe('/api/v1/generation/assets/ftd/variant-left/ps-1/latest.webp?v=3')
  })

  it('replaces an existing v= param rather than duplicating it', () => {
    expect(versionedAssetPath('/a/latest.webp?v=1', 2)).toBe('/a/latest.webp?v=2')
  })

  it('preserves other query params while setting v=', () => {
    expect(versionedAssetPath('/a/latest.webp?foo=bar', 4)).toBe('/a/latest.webp?foo=bar&v=4')
  })

  it('returns the path unchanged when version is not a positive integer', () => {
    expect(versionedAssetPath('/a/latest.webp', 0)).toBe('/a/latest.webp')
    expect(versionedAssetPath('/a/latest.webp', Number.NaN)).toBe('/a/latest.webp')
  })

  it('passes through null/empty paths', () => {
    expect(versionedAssetPath(null, 3)).toBeNull()
    expect(versionedAssetPath('', 3)).toBe('')
  })
})
