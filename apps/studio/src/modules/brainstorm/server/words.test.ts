// Rules: docs/specs/008-brainstorm/brainstorming.md, Words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WORDS_MAX_CHARACTERS, WORDS_WAIT_MS } from '../../../shared/brainstorm/limits'
import { SYSTEM_PROMPT } from '../../../shared/brainstorm/prompts'
import { Result } from '../../../shared/kernel'
import { aPlayerUid } from '../../../shared/kernel/testing'
import { installTelemetrySink } from '../../../test/telemetrySink'
import type { WordsWriter } from '../../words/server/askWords'
import { Words } from './words'

const WEBBER = aPlayerUid('webber')
const CONTEXT = { root: 'A high street', trail: [], query: 'Its empty shops' }
const NOW = new Date('2026-12-30T12:00:00.000Z')
const DIRECTIONS = JSON.stringify({
  directions: ['broaden', 'stepBack', 'deepen', 'deepen'].map((kind) => ({
    kind,
    title: 'T',
    query: 'Q',
  })),
})

let sink: ReturnType<typeof installTelemetrySink>

const writing = (...answers: string[]) => {
  const write = vi.fn<WordsWriter['write']>()
  for (const answer of answers) write.mockResolvedValueOnce(Result.ok(answer))
  return { write }
}
const directionsBy = (writer: WordsWriter | null, mode = 'production') =>
  Words.write({ writer, mode, now: () => NOW }, WEBBER, { call: 'directions' }, CONTEXT)

beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('Words.write', () => {
  it('asks once, says what the words are for, and reads the answer', async () => {
    const writer = writing(DIRECTIONS)
    const written = await directionsBy(writer)

    expect(written.ok && written.value.call).toBe('directions')
    expect(writer.write).toHaveBeenCalledTimes(1)
    expect(writer.write.mock.calls[0]?.[0]).toMatchObject({
      uid: WEBBER,
      call: 'brainstorm directions',
      about: 'A high street',
      maxCharacters: WORDS_MAX_CHARACTERS.directions,
      until: new Date(NOW.getTime() + WORDS_WAIT_MS),
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user' }],
    })
  })

  it('asks once more for an answer that does not read, within the same wait', async () => {
    const writer = writing('Sorry, no JSON here.', DIRECTIONS)
    expect((await directionsBy(writer)).ok).toBe(true)
    const [first, second] = writer.write.mock.calls.map(([asked]) => asked.until)
    expect(second).toEqual(first)
    sink.expectTelemetry({ channel: 'degraded', scope: 'words', message: 'words did not read' })
  })

  it('gives up when two answers do not read', async () => {
    const writer = writing('No.', 'No.')
    expect(await directionsBy(writer)).toMatchObject({ violation: { code: 'wordsUnreadable' } })
    expect(writer.write).toHaveBeenCalledTimes(2)
  })

  it('writes fixed words while developing, and refuses anywhere else where nobody writes', async () => {
    expect((await directionsBy(null, 'development')).ok).toBe(true)
    expect(await directionsBy(null)).toMatchObject({ violation: { code: 'wordsNotConfigured' } })
    sink.expectTelemetry({ channel: 'incident', scope: 'words' })
  })
})
