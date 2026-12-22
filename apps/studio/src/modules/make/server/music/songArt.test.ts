// Rules: information-architecture.md (Make: Music: titles and covers).
import { describe, expect, it, vi } from 'vitest'
import { SONG_WORDS_MODELS } from '../../../../shared/music/songWords'
import type { WordsModel } from '../../../brainstorm/server/wordsModel'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { songArtFor, songWordsFor, startCover } from './songArt'

const roles = (): RunRoleDependencies => ({
  roles: {
    defaults: async () => ({ remove: null, change: null, generate: 'z-image-turbo' }),
    overrides: async () => [],
  },
  enqueueLocal: vi.fn(async () => {}),
  putInput: vi.fn(async () => {}),
  gateway: { submit: vi.fn(), advance: vi.fn() },
  readLocalJob: vi.fn(async () => null),
  parameterSchemaOf: async () => [],
  now: () => '2026-12-14T00:00:00Z',
  origin: 'https://studio.test',
})

const song = {
  project: 'p',
  title: null,
  caption: 'Dreamy synthwave, warm pads',
  lyrics: '',
  coverRunId: 'run-1',
  requestedBy: 'tester',
}

const answering = (answers: Record<string, unknown>): WordsModel => ({
  run: vi.fn(async (model: string) => {
    const answer = answers[model]
    if (answer instanceof Error) throw answer
    return answer
  }),
})

describe('a song\u2019s words', () => {
  it('are asked of the first model, which answers', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: {
        response: '{"title": "Neon Coast Drive", "imagePrompt": "a coast at night"}',
      },
    })
    const art = await songArtFor({ words, roles: roles() }, song)
    expect(art).toMatchObject({ title: 'Neon Coast Drive', coverPrompt: 'a coast at night' })
    expect(words.run).toHaveBeenCalledTimes(1)
  })

  it('come from the next model when the first fails or does not read', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: new Error('5028: deprecated'),
      [SONG_WORDS_MODELS[1]]: {
        response: '{"title": "Warm Pad Nights", "imagePrompt": "warm pads"}',
      },
    })
    expect((await songArtFor({ words, roles: roles() }, song)).title).toBe('Warm Pad Nights')
    expect(words.run).toHaveBeenCalledTimes(2)
  })

  it('come with a scene for each take, from one question', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: {
        response: '{"title": "Neon Coast Drive", "imagePrompts": ["a coast", "a car", "a pier"]}',
      },
    })
    const named = await songWordsFor({ words }, song, 3)
    expect(named).toEqual({
      title: 'Neon Coast Drive',
      coverPrompts: ['a coast', 'a car', 'a pier'],
    })
    expect(words.run).toHaveBeenCalledTimes(1)
  })

  it('come from the description when no model answers in time', async () => {
    const words: WordsModel = { run: () => new Promise(() => {}) }
    const art = await songArtFor({ words, roles: roles(), timeoutMs: 5 }, song)
    expect(art.title).toBe('Dreamy Synthwave Warm')
    expect(art.coverPrompt).toContain('No text')
  })
})

describe('a song\u2019s cover', () => {
  const cover = { project: 'p', runId: 'run-2', requestedBy: 'tester', prompt: 'a coast at night' }

  it('is drawn by the default picture model under its own run', async () => {
    const dependencies = roles()
    expect(await startCover(dependencies, cover)).toEqual({ runId: 'run-2', route: 'local' })
    expect(dependencies.enqueueLocal).toHaveBeenCalledOnce()
  })

  it('never takes the song down with it when it cannot start', async () => {
    const dependencies = {
      ...roles(),
      enqueueLocal: vi.fn(async () => {
        throw new Error('the queue is away')
      }),
    }
    expect(await startCover(dependencies, cover)).toEqual({ error: 'the queue is away' })
  })
})
