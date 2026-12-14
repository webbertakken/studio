// Rules: information-architecture.md (Make: Music).
import { describe, expect, it } from 'vitest'
import type { SongRecord } from '../../../shared/music/songs'
import { lengthWords, SongDraft, withSectionTag } from './songDraft'

const model = { id: 'ace-music-v1-flash', maxSeconds: 600 }

const song = (overrides: Partial<SongRecord> = {}): SongRecord => ({
  id: 's',
  prompt: 'Synth pop, bright vocal',
  status: 'done',
  audioUrl: null,
  assetKey: 'p/music/s/v1.mp3',
  error: null,
  createdAt: '2026-12-13T10:00:00Z',
  model: 'ace-music-v1-flash',
  seed: 41,
  settings: {
    lyrics: '[Verse]\nneon',
    duration: 60,
    bpm: 118,
    sampling: { music: { temperature: 0.9 } },
    sampler: 'euler16',
  },
  plan: {
    seed: 41,
    seconds: 59.2,
    plan: { bpm: 118, keyscale: 'A major', timesignature: '4' },
    score: 'X:1\nK:A\n',
  },
  version: 1,
  take: null,
  coverPath: null,
  coverWaiting: false,
  ...overrides,
  title: overrides.title ?? overrides.prompt ?? 'Synth pop, bright vocal',
})

describe('a song draft', () => {
  it('asks a description alone of the model, every other option left to its default', () => {
    const draft = { ...SongDraft.empty(), caption: '  warm jazz piano ' }
    expect(SongDraft.request(draft, model)).toEqual({
      ok: true,
      body: { prompt: 'warm jazz piano', model: 'ace-music-v1-flash' },
    })
  })

  it('asks every option the maker set, in the request’s spelling', () => {
    const draft: SongDraft = {
      ...SongDraft.empty(),
      caption: 'synth pop',
      lyrics: '[Chorus]\nstay',
      seconds: 90,
      variations: 3,
      seed: '7',
      bpm: '120',
      keyscale: 'D major',
      timesignature: '3',
      abc: true,
      score: 'X:1\nK:D\n',
      sampling: {
        ...SongDraft.empty().sampling,
        music: { temperature: '0.8', topK: '64', topP: '', penalty: '', window: '' },
      },
      sampler: 'ab3',
      steps: '20',
      cfgScale: '1.5',
    }
    expect(SongDraft.request(draft, model)).toEqual({
      ok: true,
      body: {
        prompt: 'synth pop',
        model: 'ace-music-v1-flash',
        lyrics: '[Chorus]\nstay',
        duration: 90,
        variations: 3,
        seed: 7,
        bpm: 120,
        keyscale: 'D major',
        timesignature: 3,
        abc: true,
        score: 'X:1\nK:D',
        sampling: { music: { temperature: 0.8, topK: 64 } },
        sampler: 'ab3',
        steps: 20,
        cfgScale: 1.5,
      },
    })
    expect(SongDraft.optionsSet(draft)).toBe(9)
  })

  it('leaves the lyrics out of an instrumental', () => {
    const draft = { ...SongDraft.empty(), caption: 'ambient', lyrics: 'la', instrumental: true }
    const request = SongDraft.request(draft, model)
    expect(request.ok && request.body).not.toHaveProperty('lyrics')
  })

  it.each([
    ['no description', {}, 'Describe the song'],
    ['too much text', { caption: 'x', lyrics: 'la '.repeat(1400) }, 'at most 4096'],
    ['a song past the model', { caption: 'x', seconds: 900 }, 'at most 10:00'],
    ['a tempo past the plan', { caption: 'x', bpm: '500' }, 'tempo'],
    ['a fractional seed', { caption: 'x', seed: '1.5' }, 'seed is a whole number'],
    [
      'a temperature past its bound',
      {
        caption: 'x',
        sampling: {
          ...SongDraft.empty().sampling,
          plan: { temperature: '3', topK: '', topP: '', penalty: '', window: '' },
        },
      },
      'Plan temperature',
    ],
  ])('refuses %s, saying why', (_name, change, says) => {
    const request = SongDraft.request({ ...SongDraft.empty(), ...change }, model)
    expect(request.ok).toBe(false)
    expect(request.ok ? '' : request.message).toContain(says)
  })

  it('fills again from a song: its words, seed and settings', () => {
    const draft = SongDraft.fromSong(song())
    expect(draft).toMatchObject({
      caption: 'Synth pop, bright vocal',
      lyrics: '[Verse]\nneon',
      instrumental: false,
      seconds: 60,
      seed: '41',
      bpm: '118',
      sampler: 'euler16',
    })
    expect(draft.sampling.music.temperature).toBe('0.9')
    expect(SongDraft.fromSong(song({ settings: null })).instrumental).toBe(true)
  })

  it('covers a song by its score, lyrics and length, the style left to the maker', () => {
    expect(SongDraft.coverOf(song())).toMatchObject({
      caption: '',
      lyrics: '[Verse]\nneon',
      seconds: 59.2,
      score: 'X:1\nK:A\n',
      coverOf: 'Synth pop, bright vocal',
    })
    expect(SongDraft.coverOf(song({ plan: null, settings: {} }))).toBeNull()
  })

  it('sends the options back to their defaults, keeping the words', () => {
    const draft = { ...SongDraft.empty(), caption: 'x', lyrics: 'y', bpm: '90', seed: '3' }
    const reset = SongDraft.resetOptions(draft)
    expect(reset).toMatchObject({ caption: 'x', lyrics: 'y', bpm: '', seed: '' })
    expect(SongDraft.optionsSet(reset)).toBe(0)
  })

  it('says the wait before the press', () => {
    expect(SongDraft.waitWords(SongDraft.empty())).toBe('free · about 1 min')
    expect(SongDraft.waitWords({ ...SongDraft.empty(), seconds: 600, variations: 2 })).toBe(
      'free · about 10 min',
    )
  })
})

describe('the lyrics editor', () => {
  it('puts a section tag on a line of its own and the caret after it', () => {
    expect(withSectionTag('', 0, 'Verse')).toEqual({ lyrics: '[Verse]\n', caret: 8 })
    expect(withSectionTag('la la', 5, 'Chorus')).toEqual({
      lyrics: 'la la\n\n[Chorus]\n',
      caret: 16,
    })
    expect(withSectionTag('la\n\n', 4, 'Outro').lyrics).toBe('la\n\n[Outro]\n')
    expect(withSectionTag('la\nlo', 3, 'Bridge').lyrics).toBe('la\n\n[Bridge]\nlo')
  })

  it('says a length as minutes and seconds', () => {
    expect(lengthWords(null)).toBe('Auto')
    expect(lengthWords(90)).toBe('1:30')
    expect(lengthWords(59.2)).toBe('0:59')
  })
})
