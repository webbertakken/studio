import { describe, expect, it } from 'vitest'
import type { Sound } from './ear/sound'
import { Wav } from './ear/wav'
import { Take } from './take'

const RATE = 44_100

/** A struck tone: silence first, then a strike that dies away. */
const struck = (hertz: number, { level = 0.5, after = 0.2, fall = 0.05, seconds = 1 } = {}) => {
  const samples = Float32Array.from({ length: RATE * seconds }, (_, index) => {
    const at = index / RATE - after
    return at < 0 ? 0 : level * Math.exp(-at / fall) * Math.sin(2 * Math.PI * hertz * at)
  })
  return { rate: RATE, samples } satisfies Sound
}

const hiss = (seconds = 1): Sound => {
  let seed = 1
  return {
    rate: RATE,
    samples: Float32Array.from({ length: RATE * seconds }, () => {
      seed = (seed * 48_271) % 2_147_483_647
      return (seed / 2_147_483_647 - 0.5) * 0.6
    }),
  }
}

const cue = { seconds: 0.35, strikesWithin: 0.01, loop: false }
const ready = (sound: Sound, change: Partial<typeof cue> = {}) => {
  const take = Take.ready(Wav.write(sound), { ...cue, ...change })
  if (take === null) throw new Error('No WAV')
  return take
}
const loudest = (bytes: Uint8Array) =>
  Math.max(...(Wav.read(bytes)?.samples ?? []).map((sample) => Math.abs(sample)))

describe('a take', () => {
  it('starts where it sounds and ends within its cue', () => {
    const take = ready(struck(900))
    expect(take.faults).toEqual([])
    expect(take.seconds).toBeLessThanOrEqual(0.35)
    expect(Math.abs(Wav.read(take.wav)?.samples[200] ?? 0)).toBeGreaterThan(0)
  })

  it('is as loud as every other, however loud it was made', () => {
    const soft = loudest(ready(struck(900, { level: 0.05 })).wav)
    const loud = loudest(ready(struck(900, { level: 0.9 })).wav)
    expect(soft / loud).toBeCloseTo(1, 1)
  })

  it('names silence, static and a cut', () => {
    expect(ready({ rate: RATE, samples: new Float32Array(RATE) }).faults).toEqual(['silent'])
    expect(ready(hiss()).faults).toContain('static')
    expect(ready(struck(300, { fall: 5 })).faults).toContain('cut')
  })

  it('names a take that is flat at full scale, and none that only touches it', () => {
    const loud = struck(300, { level: 4 })
    const flat = { ...loud, samples: loud.samples.map((one) => Math.max(-1, Math.min(1, one))) }
    expect(ready(flat).faults).toContain('clipped')
    expect(ready(struck(300, { level: 1 })).faults).toEqual([])
  })

  it('names a strike that comes later than its cue has room for', () => {
    const roar = struck(300, { after: 0, fall: 5, level: 0.02 })
    const late = (after: number) => {
      const strike = struck(900, { after })
      return { ...roar, samples: roar.samples.map((one, at) => one + (strike.samples[at] ?? 0)) }
    }
    expect(ready(late(0.6)).faults).toContain('late')
    expect(ready(late(0.1)).faults).toEqual([])
    expect(Take.ready(Wav.write(late(0.6)), { seconds: 0.35, loop: false })?.faults).toContain(
      'late',
    )
  })

  it('names a sound that its file breaks off', () => {
    expect(ready(struck(900, { after: 0.95 })).faults).toContain('cut')
  })

  it('answers nothing for bytes that are no WAV', () => {
    expect(Take.ready(new Uint8Array([1, 2, 3]), cue)).toBeNull()
  })

  it('asks for whole seconds, and for a loop at least four', () => {
    expect(Take.askedSeconds({ seconds: 0.35, loop: false })).toBe(1)
    expect(Take.askedSeconds({ seconds: 1.2, loop: false })).toBe(2)
    expect(Take.askedSeconds({ seconds: 2, loop: true })).toBe(4)
  })
})
