import { describe, expect, it } from 'vitest'
import {
  firstJsonObject,
  readWordsAnswer,
  restoreClosers,
  restoreObjectOpeners,
  restoreRepeatedKeys,
  textOf,
  usageOf,
} from './wordsAnswer'

const directions = (kinds = ['broaden', 'stepBack', 'deepen', 'deepen']) => ({
  directions: kinds.map((kind, index) => ({
    kind,
    title: ` Title ${index} `,
    query: `Query ${index}?`,
  })),
})
const pictures = (count = 6) => ({
  pictures: Array.from({ length: count }, (_, index) => ({
    direction: `Way ${index}`,
    prompt: `A lantern-lit square, number ${index}`,
  })),
})
const ideas = (count = 3) => ({
  ideas: Array.from({ length: count }, (_, index) => ({
    title: `Idea ${index}`,
    body: 'It is a thing. It could work.',
    picture: 'A stall of bread at dawn',
  })),
})

describe('textOf', () => {
  it('reads every answer shape Workers AI gives (blueprint A8)', () => {
    expect(textOf({ response: 'hi' })).toBe('hi')
    expect(textOf({ response: { a: 1 } })).toBe('{"a":1}')
    expect(textOf({ choices: [{ message: { content: 'chat' } }] })).toBe('chat')
    expect(
      textOf({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ text: 'out' }] }] }),
    ).toBe('out')
    expect(textOf({ nothing: true })).toBe('')
    expect(textOf(null)).toBe('')
  })
})

describe('firstJsonObject', () => {
  it('takes the text from the first { to the last }, around prose and fences', () => {
    expect(firstJsonObject('Sure!\n```json\n{"a":{"b":1}}\n```')).toEqual({ a: { b: 1 } })
    expect(firstJsonObject('no object')).toBeNull()
    expect(firstJsonObject('{broken')).toBeNull()
    expect(firstJsonObject('{"a": }')).toBeNull()
  })

  it('restores the closer the model dropped before an array ends (bench, 2026-11-15)', () => {
    const dropped =
      '\n\n{"directions":[{"kind":"broaden","q":"a"},{"kind":"deepen","q":"b ]} in text"]}'
    expect(firstJsonObject(dropped)).toEqual({
      directions: [
        { kind: 'broaden', q: 'a' },
        { kind: 'deepen', q: 'b ]} in text' },
      ],
    })
  })
})

describe('firstJsonObject with an object opened by a bracket', () => {
  it('reads angles whose next object the model opened with [ (bench, 2026-11-18)', () => {
    const slipped =
      '{"angles":[{"name":"A","prompts":["a1","a2"],["name":"B","prompts":["b1","b2"],["name":"C","prompts":["c1","c2 ],[\\"x\\": in text"]]}]}'
    expect(firstJsonObject(slipped)).toEqual({
      angles: [
        { name: 'A', prompts: ['a1', 'a2'] },
        { name: 'B', prompts: ['b1', 'b2'] },
        { name: 'C', prompts: ['c1', 'c2 ],["x": in text'] },
      ],
    })
  })

  it('keeps its place past a character outside the basic plane', () => {
    const slipped =
      '{"angles":[{"name":"🌧️ A","prompts":["a1","a2"],["name":"B","prompts":["b1","b2"]]}]}'
    expect(firstJsonObject(slipped)).toEqual({
      angles: [
        { name: '🌧️ A', prompts: ['a1', 'a2'] },
        { name: 'B', prompts: ['b1', 'b2'] },
      ],
    })
  })

  it('leaves an array of strings alone', () => {
    expect(restoreObjectOpeners('["a",["b"]]')).toBe('["a",["b"]]')
  })
})

describe('restoreClosers', () => {
  it('closes what is left open, drops a stray closer and leaves strings alone', () => {
    expect(restoreClosers('{"a":[1,2')).toBe('{"a":[1,2]}')
    expect(restoreClosers('{"a":1}}')).toBe('{"a":1}')
    expect(restoreClosers('{"a":"\\"}]"}')).toBe('{"a":"\\"}]"}')
  })
})

describe('usageOf', () => {
  it('reads the neurons and tokens a call spent, zero for what is missing', () => {
    expect(usageOf({ usage: { neurons: 4.5, prompt_tokens: 261, completion_tokens: 90 } })).toEqual(
      { neurons: 4.5, promptTokens: 261, completionTokens: 90 },
    )
    expect(usageOf({})).toEqual({ neurons: 0, promptTokens: 0, completionTokens: 0 })
    expect(usageOf({ usage: { neurons: -1 } }).neurons).toBe(0)
  })
})

describe('readWordsAnswer', () => {
  it('reads four directions in the fixed order, trimmed (brainstorming.md, Words)', () => {
    const read = readWordsAnswer({ call: 'directions' }, { response: JSON.stringify(directions()) })
    expect(read.ok && read.value.call === 'directions' && read.value.directions[0]).toEqual({
      kind: 'broaden',
      title: 'Title 0',
      query: 'Query 0?',
    })
  })

  it('refuses directions out of order, of a wrong count or an unknown kind', () => {
    expect(
      readWordsAnswer(
        { call: 'directions' },
        {
          response: JSON.stringify(directions(['stepBack', 'broaden', 'deepen', 'deepen'])),
        },
      ).ok,
    ).toBe(false)
    expect(
      readWordsAnswer(
        { call: 'directions' },
        {
          response: JSON.stringify(directions(['broaden', 'stepBack', 'deepen'])),
        },
      ).ok,
    ).toBe(false)
    expect(
      readWordsAnswer(
        { call: 'directions' },
        {
          response: JSON.stringify(directions(['broaden', 'stepBack', 'deepen', 'sideways'])),
        },
      ).ok,
    ).toBe(false)
  })

  it('refuses an empty string anywhere', () => {
    const answer = directions()
    answer.directions[2] = { kind: 'deepen', title: '  ', query: 'q' }
    expect(readWordsAnswer({ call: 'directions' }, { response: JSON.stringify(answer) }).ok).toBe(
      false,
    )
  })

  it('reads exactly six pictures and refuses five or seven', () => {
    expect(
      readWordsAnswer({ call: 'pictures', lens: 'wide' }, { response: JSON.stringify(pictures()) })
        .ok,
    ).toBe(true)
    expect(
      readWordsAnswer({ call: 'pictures', lens: 'wide' }, { response: JSON.stringify(pictures(5)) })
        .ok,
    ).toBe(false)
    expect(
      readWordsAnswer({ call: 'pictures', lens: 'wide' }, { response: JSON.stringify(pictures(7)) })
        .ok,
    ).toBe(false)
  })

  it('reads exactly three ideas and refuses two', () => {
    expect(
      readWordsAnswer({ call: 'ideas', direction: 'd' }, { response: JSON.stringify(ideas()) }).ok,
    ).toBe(true)
    expect(
      readWordsAnswer({ call: 'ideas', direction: 'd' }, { response: JSON.stringify(ideas(2)) }).ok,
    ).toBe(false)
  })

  it('reads exactly eight angles of exactly two prompts and refuses others (brainstorming.md, Gallery view)', () => {
    const angles = (count = 8, prompts = 2) => ({
      angles: Array.from({ length: count }, (_, index) => ({
        name: ` Angle ${index} `,
        prompts: Array.from({ length: prompts }, (_, take) => `Scene ${take} of angle ${index}`),
      })),
    })
    const read = readWordsAnswer(
      { call: 'angles', taken: [] },
      { response: JSON.stringify(angles()) },
    )
    expect(read.ok && read.value.call === 'angles' ? read.value.angles[0] : null).toEqual({
      name: 'Angle 0',
      prompts: ['Scene 0 of angle 0', 'Scene 1 of angle 0'],
    })
    for (const wrong of [angles(7), angles(9), angles(8, 1), angles(8, 3)])
      expect(
        readWordsAnswer({ call: 'angles', taken: [] }, { response: JSON.stringify(wrong) }).ok,
      ).toBe(false)
  })

  it('cuts each field to its length (blueprint A8)', () => {
    const long = pictures()
    long.pictures[0] = { direction: 'x'.repeat(100), prompt: 'y'.repeat(1000) }
    const read = readWordsAnswer(
      { call: 'pictures', lens: 'wide' },
      { response: JSON.stringify(long) },
    )
    expect(read.ok && read.value.call === 'pictures' && read.value.pictures[0]).toEqual({
      direction: 'x'.repeat(40),
      prompt: 'y'.repeat(400),
    })
  })

  it('refuses an answer with no JSON object, naming why', () => {
    const read = readWordsAnswer(
      { call: 'ideas', direction: 'd' },
      { response: 'I cannot help with that.' },
    )
    expect(!read.ok && read.violation.message).toBe('no JSON object in the answer')
  })
})

describe('readWordsAnswer for the Gallery (brainstorming.md, Gallery view)', () => {
  const angle = (name: string) => ({ name, prompts: [`${name} one`, `${name} two`] })
  const answerOf = (names: ReadonlyArray<string>) => ({
    response: JSON.stringify({ angles: names.map(angle) }),
  })
  const EIGHT = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

  it('refuses angles that repeat a taken name, whatever its case and spacing', () => {
    const read = readWordsAnswer(
      { call: 'angles', taken: ['Night Market', 'Pop-up cinema'] },
      answerOf([...EIGHT.slice(0, 7), 'night  market']),
    )
    expect(read.ok ? null : read.violation.message).toBe('repeats a taken angle: night market')
  })

  it('refuses a batch that names one angle twice', () => {
    const read = readWordsAnswer(
      { call: 'angles', taken: [] },
      answerOf([...EIGHT.slice(0, 7), 'A']),
    )
    expect(read.ok ? null : read.violation.message).toBe('names one angle twice: A')
  })

  it('reads angles the model ran together without closing one and opening the next (bench, 2026-11-18)', () => {
    const together = `{"angles":[{"name":"A","prompts":["a1","a2"],"name":"B","prompts":["b1","b2"]}]}`
    expect(firstJsonObject(together)).toEqual({
      angles: [
        { name: 'A', prompts: ['a1', 'a2'] },
        { name: 'B', prompts: ['b1', 'b2'] },
      ],
    })
  })

  it('keeps a lone object with distinct keys as it is', () => {
    expect(restoreRepeatedKeys('{"a":{"b":1,"c":[{"d":2,"e":3}]}}')).toBe(
      '{"a":{"b":1,"c":[{"d":2,"e":3}]}}',
    )
  })
})
