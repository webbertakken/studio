// Rules: audition.md, Loudness: thirty sounds stand at one loudness, so that louder never wins.
import { describe, expect, it } from 'vitest'
import { Decibels } from './decibels'
import { Heard, HEARD_DB } from './heard'
import { Level } from './level'
import { Sound } from './sound'

const rate = 44_100
const tone = (loud: number, seconds = 0.3): Sound => ({
  rate,
  samples: Float32Array.from(
    { length: rate * seconds },
    (_, at) => loud * Math.sin((2 * Math.PI * 800 * at) / rate),
  ),
})
const asMade = { semitones: 0, stretch: 1, gain: 1 }

describe('a sound as it is heard', () => {
  it.each([0.02, 0.9])('stands where every other stands, made at %d', (loud) => {
    expect(Level.loudest(Heard.heard(tone(loud), asMade))).toBeCloseTo(HEARD_DB, 1)
  })

  it('is as much louder or softer as its own gain says', () => {
    const half = Heard.heard(tone(0.5), { ...asMade, gain: 0.5 })
    expect(Level.loudest(half)).toBeCloseTo(HEARD_DB + Decibels.ofAmplitude(0.5), 1)
  })

  it('has its pitch and its length', () => {
    const longer = Heard.heard(tone(0.5), { ...asMade, stretch: 1.5 })
    expect(Sound.seconds(longer)).toBeCloseTo(0.45, 3)
  })

  it('is never laid past full scale: a lone click stays a click', () => {
    const click = { rate, samples: new Float32Array(rate / 10) }
    click.samples[40] = 0.5
    expect(Sound.peak(Heard.heard(click, { ...asMade, gain: 4 }))).toBeLessThanOrEqual(1)
  })
})
