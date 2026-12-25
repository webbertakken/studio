import { describe, expect, it } from 'vitest'
import { decodeSoundTask, SOUND_MODEL_ID, SoundLimits, soundSecondsRefusal } from './sound'

const task = {
  kind: 'sound',
  prompt: 'a diesel truck engine idling, close perspective',
  seconds: 5,
  seed: 42,
  loop: true,
  ext: 'wav',
}

describe('decodeSoundTask (music-and-sfx.md, "Sound effects")', () => {
  it('reads the task the worker runs', () => {
    expect(decodeSoundTask(task)).toEqual({ ok: true, value: task })
  })

  it('reads a task with only its words', () => {
    expect(decodeSoundTask({ kind: 'sound', prompt: 'a click' })).toEqual({
      ok: true,
      value: { kind: 'sound', prompt: 'a click' },
    })
  })

  it('reads a task that varies another sound', () => {
    const varied = { ...task, initAudioUrl: 'https://studio.example/a.wav', denoise: 0.2 }
    expect(decodeSoundTask(varied)).toEqual({ ok: true, value: varied })
  })

  it.each([
    ['nothing changed', { denoise: 0 }],
    ['more than all of it changed', { denoise: 1.1 }],
    ['a blank start sound', { initAudioUrl: ' ' }],
    ['blank words', { prompt: '   ' }],
    ['no seconds', { seconds: 0 }],
    ['negative seconds', { seconds: -1 }],
    ['endless seconds', { seconds: Number.POSITIVE_INFINITY }],
    ['a fractional seed', { seed: 1.5 }],
    ['a negative seed', { seed: -1 }],
    ['a seed past the bound', { seed: SoundLimits.maxSeed + 1 }],
    ['a loop that is no boolean', { loop: 'yes' }],
    ['a format other than wav', { ext: 'mp3' }],
  ])('refuses %s', (_name, change) => {
    expect(decodeSoundTask({ ...task, ...change }).ok).toBe(false)
  })
})

describe('soundSecondsRefusal (music-and-sfx.md, "Sound effects")', () => {
  it('takes a length up to the model maximum', () => {
    expect(soundSecondsRefusal(60, 60)).toBeNull()
    expect(soundSecondsRefusal(0.5, 60)).toBeNull()
  })

  it('names the bound a longer sound breaks', () => {
    expect(soundSecondsRefusal(61, 60)).toBe(
      'duration must be above 0 and at most 60 seconds for this model, not 61',
    )
  })

  it('refuses no length at all', () => {
    expect(soundSecondsRefusal(0, 60)).not.toBeNull()
  })

  it('names the seeded model', () => {
    expect(SOUND_MODEL_ID).toBe('stable-audio-3-small-sfx')
  })
})
