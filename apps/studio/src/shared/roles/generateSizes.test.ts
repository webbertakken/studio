import { describe, expect, it } from 'vitest'
import { GENERATE_SIZES, GenerateSizes } from './generateSizes'

describe('generate sizes', () => {
  it('renders landscape 4:3, square at 1024 and small square at 512', () => {
    expect(GENERATE_SIZES).toEqual({
      landscape: { width: 1184, height: 880 },
      square: { width: 1024, height: 1024 },
      'small-square': { width: 512, height: 512 },
    })
  })

  it('reads a known size by name, and none for a name it does not know', () => {
    expect(GenerateSizes.of('small-square')).toBe('small-square')
    expect(GenerateSizes.of('square')).toBe('square')
    expect(GenerateSizes.of('huge')).toBeNull()
    expect(GenerateSizes.of(512)).toBeNull()
  })

  it('names every size for a refusal, in order', () => {
    expect(GenerateSizes.names()).toBe('landscape, square or small-square')
  })
})
