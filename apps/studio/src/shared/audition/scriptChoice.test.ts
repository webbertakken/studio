// Rules: audition.md, Narration: only what differs from the game is kept, so a line the game writes anew is seen.
import { describe, expect, it } from 'vitest'
import { docks } from './harbourLights.fixture'
import { Script, type ScriptChoice, type StandingLine } from './scriptChoice'

const [home, quay] = docks.narration.lines
if (home === undefined || quay === undefined) throw new Error('no lines')
const spoken = {
  ...docks,
  sound: undefined,
  narration: {
    says: 'one' as const,
    lines: [
      { ...home, words: { en: 'Home, and dry.', nl: 'Thuis, en droog.' }, now: { en: 'a.mp3' } },
      quay,
    ],
  },
}

const linesOf = (choice: ScriptChoice, moment = spoken) => Script.linesOf(moment, choice)
const lineOf = (choice: ScriptChoice, id: string, moment = spoken): StandingLine => {
  const line = linesOf(choice, moment).find((one) => one.id === id)
  if (line === undefined) throw new Error(`no line ${id}`)
  return line
}
const written = (text: string, language = 'en', from: ScriptChoice = Script.none) =>
  Script.write(from, lineOf(from, 'docks.a'), language, text)

describe('the lines of a moment', () => {
  it("are the game's own until somebody writes one anew", () => {
    expect(linesOf(Script.none).map(({ id, words }) => [id, words['en']])).toEqual([
      ['docks.a', 'Home, and dry.'],
      ['docks.b', 'That one found the quay all by himself!'],
    ])
    expect(lineOf(Script.none, 'docks.a')).toMatchObject({
      isAdded: false,
      written: [],
      isOut: false,
    })
  })

  it('are written anew in one language, and the others stay', () => {
    const line = lineOf(written(' Home at last. '), 'docks.a')
    expect(line.words).toEqual({ en: 'Home at last.', nl: 'Thuis, en droog.' })
    expect(line).toMatchObject({ written: ['en'], today: { en: 'Home, and dry.' }, alsoTheirs: [] })
  })

  it("are the game's again when its words are written, or none", () => {
    for (const text of ['Home, and dry.', '  '])
      expect(written(text, 'en', written('Home at last.'))).toEqual(Script.none)
    const both = written('Eindelijk thuis.', 'nl', written('Home at last.'))
    expect(Script.restore(both, 'docks.a')).toEqual(Script.none)
  })

  it('show where the game wrote the same line anew meanwhile', () => {
    const choice = written('Home at last.')
    const [first, ...rest] = spoken.narration.lines
    const theirs = {
      ...spoken,
      narration: {
        ...spoken.narration,
        lines: [{ ...first, id: 'docks.a', words: { en: 'Dry land!' } }, ...rest],
      },
    }
    expect(lineOf(choice, 'docks.a', theirs)).toMatchObject({
      words: { en: 'Home at last.' },
      today: { en: 'Dry land!' },
      alsoTheirs: ['en'],
    })
  })

  it('may be left out, and said again', () => {
    const choice = Script.leaveOut(Script.none, 'docks.b', true)
    expect(linesOf(choice).map((one) => one.isOut)).toEqual([false, true])
    expect(Script.leaveOut(choice, 'docks.b', false)).toEqual(Script.none)
  })

  it('end with those the game does not have, which leave when nothing is written in them', () => {
    const added = { id: 'own-1', today: {}, isAdded: true }
    const choice = Script.write(Script.none, added, 'en', 'Mind the gap.')
    expect(lineOf(choice, 'own-1')).toMatchObject({
      isAdded: true,
      words: { en: 'Mind the gap.' },
      now: {},
    })
    expect(linesOf(choice).map((one) => one.id)).toEqual(['docks.a', 'docks.b', 'own-1'])
    expect(Script.write(choice, added, 'en', '')).toEqual(Script.none)
  })

  it('leave with the game when it drops one that was written anew', () => {
    const [, second] = spoken.narration.lines
    const without = { ...spoken, narration: { ...spoken.narration, lines: [second] } }
    for (const choice of [written('Home at last.'), Script.leaveOut(Script.none, 'docks.a', true)])
      expect(linesOf(choice, without as typeof spoken).map((one) => one.id)).toEqual(['docks.b'])
  })
})

describe('what is settled', () => {
  it('is open again as soon as a line changes', () => {
    const settled = Script.settle(written('Home at last.'))
    expect(settled.settled).toBe(true)
    expect(written('Home!', 'en', settled).settled).toBe(false)
  })

  it('holds a line once', () => {
    const line = { id: 'docks.a', words: { en: 'Home.' }, over: { en: 'Home, and dry.' } }
    expect(Script.saved.safeParse({ lines: [line], settled: true }).success).toBe(true)
    expect(Script.saved.safeParse({ lines: [line, line], settled: true }).success).toBe(false)
  })
})
