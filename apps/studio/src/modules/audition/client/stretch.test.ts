// Rules: audition.md, Sounds: a sound bent a little is the same sound at another pitch or another length, never both by
// accident.
import { describe, expect, it } from 'vitest'
import { bentSamples } from './stretch'

const RATE = 44_100
const tone = (hertz: number, seconds: number) =>
  Float32Array.from({ length: Math.round(RATE * seconds) }, (_, index) =>
    Math.sin((2 * Math.PI * hertz * index) / RATE),
  )

/** How often a second it crosses nothing upwards: the pitch of a plain tone, past its first and before its last part. */
const pitchOf = (samples: Float32Array) => {
  const middle = samples.subarray(
    Math.floor(samples.length * 0.2),
    Math.floor(samples.length * 0.8),
  )
  let crossings = 0
  middle.forEach((sample, index) => {
    if (index > 0 && middle[index - 1]! < 0 && sample >= 0) crossings += 1
  })
  return crossings / (middle.length / RATE)
}

describe('a bent sound', () => {
  const made = tone(440, 0.4)

  it('is the very same one when nothing was asked', () => {
    expect(bentSamples(made, RATE, { semitones: 0, stretch: 1 })).toBe(made)
  })

  it.each([
    [12, 1, 880],
    [-12, 1, 220],
    [0, 1.5, 440],
    [0, 0.5, 440],
    [7, 1.5, 659],
  ])('of %i semitones and %d times as long keeps to both', (semitones, stretch, hertz) => {
    const bent = bentSamples(made, RATE, { semitones, stretch })
    expect(bent.length).toBe(Math.round(made.length * stretch))
    expect(Math.abs(pitchOf(bent) / hertz - 1)).toBeLessThan(0.04)
  })

  it('ends in silence, never in a click, and grows no louder', () => {
    const bent = bentSamples(made, RATE, { semitones: 4, stretch: 0.6 })
    expect(Math.abs(bent.at(-1)!)).toBe(0)
    expect(Math.max(...bent)).toBeLessThan(1.3)
  })
})
