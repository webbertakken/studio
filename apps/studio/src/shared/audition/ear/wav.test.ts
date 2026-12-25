// Rules: audition.md, "Who may open a game": a game brings its own sounds, so what a file says of itself is checked.
import { describe, expect, it } from 'vitest'
import { Wav } from './wav'

const written = (rate: number) => Wav.write({ rate, samples: Float32Array.from([0, 0.5, -0.5]) })

describe('a WAV that a game brings', () => {
  it('is read as it was written', () => {
    const sound = Wav.read(written(44_100))
    expect(sound?.rate).toBe(44_100)
    expect(Array.from(sound?.samples ?? [], (sample) => Math.round(sample * 100) / 100)).toEqual([
      0, 0.5, -0.5,
    ])
  })

  it.each([10, 4_000_000_000])('is no sound when it says %d samples a second', (rate) => {
    expect(Wav.read(written(rate))).toBeNull()
  })

  it('is no sound without a channel', () => {
    const bytes = written(44_100)
    bytes[22] = 0
    expect(Wav.read(bytes)).toBeNull()
  })
})
