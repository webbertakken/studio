// Rules: information-architecture.md (Make: Music: titles and covers).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../../server/test/testD1'
import { DAILY_NEURON_BUDGET } from '../../../../shared/brainstorm/limits'
import { aPlayerUid } from '../../../../shared/kernel/testing'
import { SONG_WORDS_MODELS } from '../../../../shared/music/songWords'
import { recordWordCall } from '../../../brainstorm/server/wordCall.fixture'
import { WordCallRepository } from '../../../brainstorm/server/wordCallRepository'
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

const MAKER = aPlayerUid('maker')
const NOW = new Date('2026-12-25T07:00:00.000Z')

let database: TestDatabase
let calls: WordCallRepository

beforeEach(() => {
  database = migratedTestDatabase()
  calls = new WordCallRepository(database)
})

const answering = (answers: Record<string, unknown>): WordsModel => ({
  run: vi.fn(async (model: string) => {
    const answer = answers[model]
    if (answer instanceof Error) throw answer
    return answer
  }),
})

const counted = (model: WordsModel | null, timeoutMs?: number) => {
  let ids = 0
  return {
    model,
    mode: 'production',
    calls,
    now: () => NOW,
    newId: () => `call-${(ids += 1)}`,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }
}

const countedCalls = async () =>
  (
    await database
      .prepare('SELECT uid, day, call, model, ok, neurons FROM brainstormWordCalls ORDER BY id')
      .all()
  ).results

const spendTheDay = (neurons: number) =>
  recordWordCall(calls, {
    id: 'spent',
    uid: aPlayerUid('somebody'),
    day: '2026-12-25',
    call: 'ideas',
    model: SONG_WORDS_MODELS[0],
    ok: true,
    neurons,
    promptTokens: 0,
    completionTokens: 0,
    ms: 1,
    createdAt: NOW.toISOString(),
  })

describe('a song\u2019s words', () => {
  it('are asked of the first model, which answers', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: {
        response: '{"title": "Neon Coast Drive", "imagePrompt": "a coast at night"}',
      },
    })
    const art = await songArtFor({ words: counted(words), roles: roles() }, MAKER, song)
    expect(art).toMatchObject({ title: 'Neon Coast Drive', coverPrompt: 'a coast at night' })
    expect(words.run).toHaveBeenCalledTimes(1)
  })

  it('draw the scene the model wrote for a song whose maker named it in two words', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: { response: '{"title": "Loose Change", "imagePrompt": "coins"}' },
    })
    const named = await songWordsFor(counted(words), MAKER, { ...song, title: 'Loose Change' }, 1)
    expect(named).toEqual({ title: 'Loose Change', coverPrompts: ['coins'] })
    expect(words.run).toHaveBeenCalledTimes(1)
  })

  it('come from the next model when the first fails or does not read', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: new Error('5028: deprecated'),
      [SONG_WORDS_MODELS[1]]: {
        response: '{"title": "Warm Pad Nights", "imagePrompt": "warm pads"}',
      },
    })
    expect((await songArtFor({ words: counted(words), roles: roles() }, MAKER, song)).title).toBe(
      'Warm Pad Nights',
    )
    expect(words.run).toHaveBeenCalledTimes(2)
  })

  it('come with a scene for each take, from one question', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: {
        response: '{"title": "Neon Coast Drive", "imagePrompts": ["a coast", "a car", "a pier"]}',
      },
    })
    const named = await songWordsFor(counted(words), MAKER, song, 3)
    expect(named).toEqual({
      title: 'Neon Coast Drive',
      coverPrompts: ['a coast', 'a car', 'a pier'],
    })
    expect(words.run).toHaveBeenCalledTimes(1)
  })

  it('come from the description when no model answers in time', async () => {
    const words: WordsModel = { run: () => new Promise(() => {}) }
    const art = await songArtFor({ words: counted(words, 5), roles: roles() }, MAKER, song)
    expect(art.title).toBe('Dreamy Synthwave Warm')
    expect(art.coverPrompt).toContain('No text')
  })

  it('are counted with every words call of the studio, those that did not read too', async () => {
    const words = answering({
      [SONG_WORDS_MODELS[0]]: { response: 'Sorry, no JSON here.', usage: { neurons: 31 } },
      [SONG_WORDS_MODELS[1]]: {
        response: '{"title": "Warm Pad Nights", "imagePrompt": "warm pads"}',
        usage: { neurons: 12 },
      },
    })
    await songWordsFor(counted(words), MAKER, song, 1)
    const row = { uid: MAKER, day: '2026-12-25', call: 'song' }
    expect(await countedCalls()).toEqual([
      { ...row, model: SONG_WORDS_MODELS[0], ok: 0, neurons: 31 },
      { ...row, model: SONG_WORDS_MODELS[1], ok: 1, neurons: 12 },
    ])
  })

  it('come from the description once the free neurons of the day are spent, and no model is asked', async () => {
    await spendTheDay(DAILY_NEURON_BUDGET)
    const words = answering({})
    const named = await songWordsFor(counted(words), MAKER, song, 2)
    expect(named.title).toBe('Dreamy Synthwave Warm')
    expect(named.coverPrompts).toHaveLength(2)
    expect(words.run).not.toHaveBeenCalled()
  })

  it('are asked of a model while neurons are left', async () => {
    await spendTheDay(DAILY_NEURON_BUDGET - 1)
    const words = answering({
      [SONG_WORDS_MODELS[0]]: {
        response: '{"title": "Neon Coast Drive", "imagePrompt": "a coast"}',
      },
    })
    expect((await songWordsFor(counted(words), MAKER, song, 1)).title).toBe('Neon Coast Drive')
  })

  it('come from the description when the count is away: a song never waits for it', async () => {
    const words = answering({})
    const away = new WordCallRepository({
      prepare: () => {
        throw new Error('the database is away')
      },
    } as never)
    const named = await songWordsFor({ ...counted(words), calls: away }, MAKER, song, 1)
    expect(named.title).toBe('Dreamy Synthwave Warm')
    expect(words.run).not.toHaveBeenCalled()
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
