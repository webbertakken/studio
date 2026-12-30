// Rules: information-architecture.md (Make: Music: titles and covers).
import { describe, expect, it, vi } from 'vitest'
import { Result } from '../../../../shared/kernel'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import type { WordsWriter } from '../../../words/server/askWords'
import { SONG_WORDS_WAIT_MS, songArtFor, songWordsFor, startCover } from './songArt'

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

const MAKER = aPlayerUid('maker')

const writerOf = (...answers: Awaited<ReturnType<WordsWriter['write']>>[]) => {
  const write = vi.fn<WordsWriter['write']>()
  for (const answer of answers) write.mockResolvedValueOnce(answer)
  return write
}
const wordsBy = (write: WordsWriter['write']) => ({
  writer: { write },
  mode: 'production',
  now: () => new Date('2026-12-30T07:00:00.000Z'),
})
const nameOf = (write: WordsWriter['write'], change: Partial<typeof song> = {}, takes = 1) =>
  songWordsFor(wordsBy(write), MAKER, { ...song, ...change }, takes)

describe('a song\u2019s words', () => {
  it('are written once, for its name and what its cover shows', async () => {
    const write = writerOf(
      Result.ok('{"title": "Neon Coast Drive", "imagePrompt": "a coast at night"}'),
    )
    const art = await songArtFor({ words: wordsBy(write), roles: roles() }, MAKER, song)
    expect(art).toMatchObject({ title: 'Neon Coast Drive', coverPrompt: 'a coast at night' })
    expect(write).toHaveBeenCalledTimes(1)
    expect(write.mock.calls[0]?.[0]).toMatchObject({
      call: 'song name',
      about: 'Dreamy synthwave, warm pads',
      until: new Date(Date.parse('2026-12-30T07:00:00.000Z') + SONG_WORDS_WAIT_MS),
    })
  })

  it('keep the name of a maker who gave one', async () => {
    const write = writerOf(Result.ok('{"title": "Another", "imagePrompt": "coins"}'))
    const named = await songWordsFor(wordsBy(write), MAKER, { ...song, title: 'Loose Change' }, 1)
    expect(named).toEqual({ title: 'Loose Change', coverPrompts: ['coins'] })
  })

  it('come with a scene for each take, from one question', async () => {
    const write = writerOf(
      Result.ok('{"title": "Neon Coast Drive", "imagePrompts": ["a coast", "a car", "a pier"]}'),
    )
    expect((await nameOf(write, {}, 3)).coverPrompts).toEqual(['a coast', 'a car', 'a pier'])
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('come from the description when none come in time', async () => {
    const write = writerOf(Result.fail({ code: 'wordsAway', message: 'No words came.' }))
    const named = await nameOf(write, {}, 2)
    expect(named.title).toBe('Dreamy Synthwave Warm')
    expect(named.coverPrompts).toHaveLength(2)
    expect(named.coverPrompts[0]).toContain('No text')
  })

  it('come from the description when asking fails: a song never waits for it', async () => {
    const write = vi.fn<WordsWriter['write']>().mockRejectedValue(new Error('the database is away'))
    expect((await nameOf(write)).title).toBe('Dreamy Synthwave Warm')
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
