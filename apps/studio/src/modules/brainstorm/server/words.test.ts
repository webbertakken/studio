import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migratedTestDatabase, type TestDatabase } from '../../../server/test/testD1'
import {
  DAILY_NEURON_BUDGET,
  SECOND_TEXT_MODEL,
  TEXT_MODEL,
  WORD_CALLS_PER_MINUTE,
} from '../../../shared/brainstorm/limits'
import {
  SYSTEM_PROMPT,
  type WordsContext,
  type WordsRequest,
} from '../../../shared/brainstorm/prompts'
import type { PlayerUid } from '../../../shared/kernel'
import { aPlayerUid } from '../../../shared/kernel/testing'
import { installTelemetrySink } from '../../../test/telemetrySink'
import { WordCallRepository } from './wordCallRepository'
import { Words, type WordsDependencies } from './words'
import type { WordsModel } from './wordsModel'

const WEBBER = aPlayerUid('webber')
const CONTEXT = { root: 'A high street', trail: [], query: 'A high street' }
const DIRECTIONS = {
  directions: ['broaden', 'stepBack', 'deepen', 'deepen'].map((kind) => ({
    kind,
    title: 'T',
    query: 'Q',
  })),
}
const good = { response: JSON.stringify(DIRECTIONS), usage: { neurons: 5, prompt_tokens: 260 } }
const bad = { response: 'Sorry, no JSON here.', usage: { neurons: 3 } }

let database: TestDatabase
let calls: WordCallRepository
let sink: ReturnType<typeof installTelemetrySink>
let clock: number

const dependencies = (model: WordsModel | null, over: Partial<WordsDependencies> = {}) => {
  let ids = 0
  return {
    model,
    mode: 'production',
    calls,
    now: () => new Date((clock += 100)),
    newId: () => `call-${(ids += 1)}`,
    ...over,
  }
}

const rows = async () =>
  (
    await database
      .prepare('SELECT model, ok, neurons FROM brainstormWordCalls ORDER BY id')
      .all<{ model: string; ok: number; neurons: number }>()
  ).results

const modelAnswering = (...answers: unknown[]) => {
  const run = vi.fn<WordsModel['run']>()
  for (const answer of answers)
    run.mockImplementationOnce(async () => {
      if (answer instanceof Error) throw answer
      return answer
    })
  return { run }
}

/** A route's order: admitted (rate and budget), then written. */
const admitThenWrite = async (
  dependencies: WordsDependencies,
  uid: PlayerUid,
  request: WordsRequest,
  context: WordsContext,
) => Words.write(dependencies, uid, request, context, await Words.admit(dependencies, uid))

beforeEach(() => {
  database = migratedTestDatabase()
  calls = new WordCallRepository(database)
  sink = installTelemetrySink()
  clock = Date.parse('2026-11-14T12:00:00.000Z')
})
afterEach(() => sink.uninstall())

describe('Words.admit', () => {
  it('admits a studio with no model without reading D1 (brainstorming.md, Words)', async () => {
    const callsSince = vi.spyOn(calls, 'callsSince')
    expect(await Words.admit(dependencies(null, { mode: 'development' }), WEBBER)).toBeNull()
    expect(callsSince).not.toHaveBeenCalled()
  })

  it('reads the rate and the budget together (brainstorming.md, Speed)', async () => {
    let pending = 0
    let together = 0
    const track = async <T>(read: () => Promise<T>) => {
      pending += 1
      together = Math.max(together, pending)
      await Promise.resolve()
      const value = await read()
      pending -= 1
      return value
    }
    const callsSince = calls.callsSince.bind(calls)
    const spentNeurons = calls.spentNeurons.bind(calls)
    vi.spyOn(calls, 'callsSince').mockImplementation((...args) => track(() => callsSince(...args)))
    vi.spyOn(calls, 'spentNeurons').mockImplementation((...args) =>
      track(() => spentNeurons(...args)),
    )
    expect(await Words.admit(dependencies(modelAnswering(good)), WEBBER)).toBeNull()
    expect(together).toBe(2)
  })

  it('passes a refusal it read on to the write, which calls nothing', async () => {
    const model = modelAnswering(good)
    const written = await Words.write(
      dependencies(model),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
      { code: 'wordsTooFast', message: 'Too fast.' },
    )
    expect(!written.ok && written.violation.code).toBe('wordsTooFast')
    expect(model.run).not.toHaveBeenCalled()
  })
})

describe('Words.write', () => {
  it('reads the first model’s answer and records its neurons (brainstorming.md, Words)', async () => {
    const model = modelAnswering(good)
    const written = await admitThenWrite(
      dependencies(model),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(written.ok && written.value.call).toBe('directions')
    expect(model.run).toHaveBeenCalledTimes(1)
    const [modelId, input] = model.run.mock.calls[0]!
    expect(modelId).toBe(TEXT_MODEL)
    expect(input.messages[0]?.content).toBe(SYSTEM_PROMPT)
    expect(input).toMatchObject({ max_tokens: 900, temperature: 0.9 })
    expect(await rows()).toEqual([{ model: TEXT_MODEL, ok: 1, neurons: 5 }])
    sink.expectTelemetry({
      scope: 'brainstorm',
      message: 'words written',
      channel: 'trace',
      fieldsContaining: { call: 'directions', ok: true, attempt: 1, neurons: 5 },
    })
  })

  it('asks the first model again, then the second, recording every attempt', async () => {
    const model = modelAnswering(bad, new Error('capacity'), good)
    const written = await admitThenWrite(
      dependencies(model),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(written.ok).toBe(true)
    expect(model.run.mock.calls.map(([id]) => id)).toEqual([
      TEXT_MODEL,
      TEXT_MODEL,
      SECOND_TEXT_MODEL,
    ])
    expect(model.run.mock.calls[2]?.[1].messages[0]?.content).toBe(SYSTEM_PROMPT)
    expect(await rows()).toEqual([
      { model: TEXT_MODEL, ok: 0, neurons: 3 },
      { model: TEXT_MODEL, ok: 0, neurons: 0 },
      { model: SECOND_TEXT_MODEL, ok: 1, neurons: 5 },
    ])
    sink.expectTelemetry({
      channel: 'degraded',
      message: 'words did not read',
      fieldsContaining: { reason: 'capacity' },
    })
  })

  it('fails as wordsUnreadable when no attempt reads', async () => {
    const written = await admitThenWrite(
      dependencies(modelAnswering(bad, bad, bad)),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(!written.ok && written.violation.code).toBe('wordsUnreadable')
  })

  it('gives up on an attempt at its timeout', async () => {
    const model = { run: vi.fn<WordsModel['run']>(() => new Promise(() => undefined)) }
    const written = await admitThenWrite(
      dependencies(model, { timeoutMs: 5 }),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(!written.ok && written.violation.code).toBe('wordsUnreadable')
    expect(model.run).toHaveBeenCalledTimes(3)
  })

  it('refuses past the day’s neuron budget, spending nothing (brainstorming.md, Words: Budget)', async () => {
    await calls.recordWordCall({
      id: 'x',
      uid: aPlayerUid('other'),
      day: '2026-11-14',
      call: 'ideas',
      model: TEXT_MODEL,
      ok: true,
      neurons: DAILY_NEURON_BUDGET,
      promptTokens: 0,
      completionTokens: 0,
      ms: 1,
      createdAt: '2026-11-14T00:00:00.000Z',
    })
    const model = modelAnswering(good)
    const written = await admitThenWrite(
      dependencies(model),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(!written.ok && written.violation.code).toBe('wordsBudgetSpent')
    expect(model.run).not.toHaveBeenCalled()
  })

  it('refuses the operator’s call past the rate (brainstorming.md, Words: Rate)', async () => {
    for (let index = 0; index < WORD_CALLS_PER_MINUTE; index += 1)
      await calls.recordWordCall({
        id: `r${index}`,
        uid: WEBBER,
        day: '2026-11-14',
        call: 'ideas',
        model: TEXT_MODEL,
        ok: true,
        neurons: 0,
        promptTokens: 0,
        completionTokens: 0,
        ms: 1,
        createdAt: '2026-11-14T11:59:30.000Z',
      })
    const written = await admitThenWrite(
      dependencies(modelAnswering(good)),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(!written.ok && written.violation.code).toBe('wordsTooFast')
  })

  it('writes fixed words that quote the query in development, calling nothing', async () => {
    const written = await admitThenWrite(
      dependencies(null, { mode: 'development' }),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(
      written.ok && written.value.call === 'directions' && written.value.directions[0]?.title,
    ).toBe('Wider: A high street')
    expect(await rows()).toEqual([])
  })

  it('writes fixed pictures and ideas of the right counts in development', async () => {
    const development = dependencies(null, { mode: 'development' })
    const pictures = await admitThenWrite(
      development,
      WEBBER,
      { call: 'pictures', lens: 'deep' },
      CONTEXT,
    )
    const ideas = await admitThenWrite(
      development,
      WEBBER,
      { call: 'ideas', direction: 'Wider' },
      CONTEXT,
    )
    expect(
      pictures.ok && pictures.value.call === 'pictures' && pictures.value.pictures,
    ).toHaveLength(6)
    expect(ideas.ok && ideas.value.call === 'ideas' && ideas.value.ideas).toHaveLength(3)
  })

  it('writes eight fixed angles of two prompts in development, unlike the taken ones (brainstorming.md, Gallery view)', async () => {
    const written = await admitThenWrite(
      dependencies(null, { mode: 'development' }),
      WEBBER,
      { call: 'angles', taken: ['Way 1', 'Way 2'] },
      CONTEXT,
    )
    const angles = written.ok && written.value.call === 'angles' ? written.value.angles : []
    expect(angles).toHaveLength(8)
    expect(angles[0]?.name).toBe('Way 3')
    expect(angles.every((angle) => angle.prompts.length === 2)).toBe(true)
  })

  it('lets the angles call write longer: eight angles of two prompts', async () => {
    const model = modelAnswering(good)
    await admitThenWrite(dependencies(model), WEBBER, { call: 'angles', taken: [] }, CONTEXT)
    expect(model.run.mock.calls[0]?.[1]).toMatchObject({ max_tokens: 1600 })
  })

  it('refuses a production studio without the binding as an incident', async () => {
    const written = await admitThenWrite(
      dependencies(null),
      WEBBER,
      { call: 'directions' },
      CONTEXT,
    )
    expect(!written.ok && written.violation.code).toBe('wordsNotConfigured')
    sink.expectTelemetry({ channel: 'incident', fieldsContaining: { code: 'wordsNotConfigured' } })
  })
})
