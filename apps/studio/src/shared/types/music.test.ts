// Rules: models-and-profiles.md ("Music model").
import { describe, expect, it } from 'vitest'
import {
  decodeMusicTask,
  decodeSongMeta,
  MusicLimits,
  musicSecondsRefusal,
  musicTextRefusal,
  randomMusicSeed,
} from './music'

const task = {
  kind: 'music',
  caption: 'Synth pop, bright vocal',
  lyrics: '[Verse]\nneon',
  duration: 150,
  seed: 42,
  score: 'X:1\nK:C\nC|',
  bpm: 118,
  keyscale: 'A major',
  timesignature: 4,
  ext: 'mp3',
  options: { abc: false, sampler: 'euler50', sampling: { music: { top_k: 80 } } },
}

describe('decodeMusicTask', () => {
  it('reads every option the worker runs', () => {
    expect(decodeMusicTask(task)).toEqual({ ok: true, value: task })
  })

  it('drops the typed sampling fields: the parameters carry them as options', () => {
    const decoded = decodeMusicTask({ kind: 'music', caption: 'jazz', sampler: 'ab3', cfgScale: 2 })
    expect(decoded).toEqual({ ok: true, value: { kind: 'music', caption: 'jazz' } })
  })

  it('reads a task with only its description', () => {
    expect(decodeMusicTask({ kind: 'music', caption: 'jazz' })).toEqual({
      ok: true,
      value: { kind: 'music', caption: 'jazz' },
    })
  })

  it.each([
    ['a blank description', { caption: ' ' }],
    ['no length', { duration: 0 }],
    ['a song past the service', { duration: MusicLimits.maxSeconds + 1 }],
    ['a fractional seed', { seed: 1.5 }],
    ['a tempo past the plan', { bpm: 301 }],
    ['no beats per bar', { timesignature: 0 }],
    ['a blank score', { score: '' }],
    ['options that are no map', { options: ['abc'] }],
    ['a format other than mp3 or wav', { ext: 'flac' }],
  ])('refuses %s', (_name, change) => {
    expect(decodeMusicTask({ ...task, ...change }).ok).toBe(false)
  })
})

describe('the text and length of a song', () => {
  it('fit within 4096 characters, counted as characters', () => {
    expect(musicTextRefusal('a'.repeat(4000), 'b'.repeat(96))).toBeNull()
    expect(musicTextRefusal('a'.repeat(4000), 'b'.repeat(97))).toContain('4097 characters')
    expect(musicTextRefusal('♭'.repeat(4096), '')).toBeNull()
  })

  it('last above 0 and at most the model’s longest', () => {
    expect(musicSecondsRefusal(600, 600)).toBeNull()
    expect(musicSecondsRefusal(601, 600)).toContain('at most 600')
    expect(musicSecondsRefusal(Number.NaN, 600)).toContain('not NaN')
  })

  it('draws whole seeds within bounds', () => {
    expect(randomMusicSeed(() => 0)).toBe(0)
    expect(randomMusicSeed(() => 0.999_999_999_9)).toBe(MusicLimits.maxSeed)
  })
})

describe('decodeSongMeta', () => {
  it('reads a worker’s plan, the metre as text', () => {
    const meta = {
      seed: 7,
      seconds: 30,
      plan: { bpm: 79, keyscale: 'B minor', timesignature: 4, duration: 30, language: 'en' },
      score: null,
    }
    expect(decodeSongMeta(meta)).toEqual({
      ok: true,
      value: { ...meta, plan: { ...meta.plan, timesignature: '4' } },
    })
  })

  it('reads what is missing as null', () => {
    expect(decodeSongMeta({})).toEqual({
      ok: true,
      value: { seed: null, seconds: null, plan: null, score: null },
    })
  })
})
