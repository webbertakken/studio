// Rules: audition.md, Narration: what is written is saved as soon as the person stops, one writing is one step to undo,
// and nobody's words are lost.
import { describe, expect, it, vi } from 'vitest'
import type { AskedVoice, ChosenScript, OpenGame } from '../../../../shared/audition/auditionApi'
import { docks, harbour, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import { Script, type ScriptChoice } from '../../../../shared/audition/scriptChoice'
import type { SaveAnswer } from '../choiceKeeper'
import { createScriptDesk } from './scriptDesk'
import type { SayAnswer } from './voiceDesk'

const keeper = {
  id: 'keeper',
  name: 'The keeper',
  maker: 'elevenlabs',
  voice: 'keeper-1',
  model: 'eleven_v4',
  speaks: ['en'],
}
const farewell = {
  id: 'boat.leaves',
  name: 'A boat casts off',
  group: 'night',
  when: 'A ferry lets go of the quay',
  narration: { lines: [{ id: 'leaves.a', words: { en: 'Off you go!' } }] },
}
const [home, quay] = docks.narration.lines
const spoken = {
  ...docks,
  narration: {
    lines: [
      { ...home, now: { en: 'said/a.mp3' } },
      { ...quay, now: { en: 'said/b.mp3' } },
    ],
  },
}

/** The file of the call with this id. */
const fileOf = (call: string) => `${call.replace('call-', '').padStart(64, '0')}.mp3`

const open = (scripts: Record<string, ChosenScript> = {}) => {
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may: 'chooses', pushedAt: null },
    sheet: readSheet({ voices: [keeper], moments: [spoken, lamp, farewell, harbour] }),
    files: { 'said/a.mp3': 'a', 'said/b.mp3': 'b' },
    takes: {},
    sounds: {},
    scripts,
    recordings: [],
    songs: {},
    music: {},
  }
  const timers = new Map<number, { at: number; run: () => void }>()
  let clock = 0
  let timer = 0
  /** Lets so much time pass, with everything that waits for it. */
  const pass = async (milliseconds: number) => {
    const end = clock + milliseconds
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve))
      const [next] = [...timers]
        .filter(([, one]) => one.at <= end)
        .toSorted((a, b) => a[1].at - b[1].at)
      if (next === undefined) break
      timers.delete(next[0])
      clock = next[1].at
      next[1].run()
    }
    clock = end
  }
  let revision = 0
  const save = vi.fn(
    async (_moment: string, _choice: ScriptChoice, _revision: number): Promise<SaveAnswer> => ({
      ok: true,
      revision: (revision += 1),
    }),
  )
  const play = vi.fn(async () => 2)
  const theirs = vi.fn(async (): Promise<OpenGame | null> => null)
  let calls = 0
  let left = 100
  const ask = vi.fn(
    async (
      _moment: string,
      line: string,
      { id, language, words }: AskedVoice,
    ): Promise<SayAnswer> => ({
      ok: true,
      recording: { id, line, language, words, file: fileOf(id) },
      left: (left -= words.length),
    }),
  )
  const desk = createScriptDesk(game, 'boat.docks', {
    ears: { play, hush: vi.fn() },
    urlOf: (file) => `/${file}`,
    save,
    look: theirs,
    now: () => clock,
    newId: () => 'new',
    newCall: () => `call-${(calls += 1)}`,
    askVoice: async () => ({ standing: 'ready', left: 100, most: 200 }),
    say: ask,
    after: (milliseconds, run) => {
      const mine = (timer += 1)
      timers.set(mine, { at: clock + milliseconds, run })
      return () => timers.delete(mine)
    },
  })
  const words = () =>
    desk.linesAt().map((line) => (line.isOut ? `(${line.words['en']})` : (line.words['en'] ?? '')))
  const heard = () =>
    (play.mock.calls as unknown as [{ url: string }][]).map(([voice]) => voice.url)
  return { desk, save, play, theirs, pass, words, heard, game, ask }
}

const FIRST = 'Home, and dry. Mostly dry.'
const SECOND = 'That one found the quay all by himself!'

describe('writing', () => {
  it('is saved once the person stops, and keeps every letter on the page', async () => {
    const { desk, save, pass, words } = open()
    for (const text of ['Home', 'Home at', 'Home at ']) desk.write('docks.a', 'en', text)
    expect(save).not.toHaveBeenCalled()
    await pass(1000)
    expect(save).toHaveBeenCalledTimes(1)
    const [line] = desk.linesAt()
    expect(line && desk.wordsOf(line, 'en')).toBe('Home at ')
    expect(words()).toEqual(['Home at', SECOND])
  })

  it('is one step to undo, however often it was saved', async () => {
    const { desk, pass, words } = open()
    desk.write('docks.a', 'en', 'Home at')
    await pass(1000)
    desk.write('docks.a', 'en', 'Home at last.')
    await pass(1000)
    desk.done()
    expect(words()).toEqual(['Home at last.', SECOND])
    expect(desk.undo()).toBe('boat.docks')
    expect(words()).toEqual([FIRST, SECOND])
    expect(desk.canUndo()).toBe(false)
  })

  it('is no change when nothing changed', async () => {
    const { desk, save, pass } = open()
    desk.write('docks.a', 'en', FIRST)
    desk.done()
    await pass(0)
    expect(save).not.toHaveBeenCalled()
    expect(desk.canUndo()).toBe(false)
  })

  it('is kept as the person walks away to another moment', async () => {
    const { desk, save, pass } = open()
    desk.write('docks.a', 'en', 'Home!')
    desk.open('boat.leaves')
    await pass(0)
    expect(save.mock.calls.map(([moment, choice]) => [moment, choice.lines[0]?.words])).toEqual([
      ['boat.docks', { en: 'Home!' }],
    ])
  })
})

describe('a line', () => {
  it('may be never said, or said again as the game has it', () => {
    const { desk, words } = open()
    desk.leaveOut('docks.b', true)
    desk.write('docks.a', 'en', 'Home!')
    desk.done()
    expect(words()).toEqual(['Home!', `(${SECOND})`])
    desk.restore('docks.a')
    desk.leaveOut('docks.b', false)
    expect(words()).toEqual([FIRST, SECOND])
  })

  it('that was begun is gone again when nothing is written in it', async () => {
    const { desk, words, save, pass } = open()
    desk.add()
    expect(desk.get().hand).toBe('own-new')
    expect(words()).toEqual([FIRST, SECOND, ''])
    desk.done()
    expect(words()).toEqual([FIRST, SECOND])
    desk.add()
    desk.write('own-new', 'en', 'Mind the gap.')
    desk.done()
    expect(words()).toEqual([FIRST, SECOND, 'Mind the gap.'])
    await pass(0)
    expect(save).toHaveBeenCalledTimes(1)
  })
})

describe('hearing', () => {
  it('goes through every line that is said, and holds with the same key', async () => {
    const { desk, pass, heard } = open({
      'boat.docks': {
        ...Script.leaveOut(Script.none, { id: 'docks.a', was: [] }, true),
        revision: 1,
      },
    })
    desk.all()
    await pass(100)
    expect(heard()).toEqual(['/b'])
    desk.leaveOut('docks.a', false)
    desk.all()
    desk.all()
    await pass(3000)
    expect(heard()).toEqual(['/b', '/a', '/b'])
    await pass(3000)
    expect(desk.get()).toMatchObject({ isSayingAll: false, saying: null })
  })

  it('falls silent when the line that is said is pressed again', async () => {
    const { desk, pass } = open()
    desk.press('docks.a')
    await pass(100)
    expect(desk.get().saying).toMatchObject({ line: 'docks.a', seconds: 2 })
    desk.press('docks.a')
    expect(desk.get().saying).toBeNull()
  })

  it('says so where a line has no voice', async () => {
    const { desk, pass } = open()
    desk.open('boat.leaves')
    desk.press('leaves.a')
    await pass(0)
    expect(desk.get().notice).toBe('This line has no voice yet.')
  })
})

describe('settling', () => {
  it('leads to the next moment that speaks and is open', () => {
    const { desk } = open()
    expect(desk.settle()).toBe('boat.leaves')
    expect(desk.choiceAt('boat.docks').settled).toBe(true)
    desk.open('boat.leaves')
    expect(desk.settle()).toBeNull()
  })
})

describe('two people at once', () => {
  it("shows the other's lines, and says so", async () => {
    const { desk, save, theirs, pass, words, game } = open()
    const other = Script.write(
      Script.none,
      { id: 'docks.a', today: { en: FIRST }, isAdded: false, was: [] },
      'en',
      'Dry land!',
    )
    save.mockResolvedValueOnce({ ok: false, status: 409, why: 'Somebody wrote here since' })
    theirs.mockResolvedValueOnce({ ...game, scripts: { 'boat.docks': { ...other, revision: 4 } } })
    desk.leaveOut('docks.b', true)
    await pass(0)
    expect(words()).toEqual(['Dry land!', SECOND])
    expect(desk.get().notice).toContain('Somebody else wrote here')
    desk.leaveOut('docks.b', true)
    await pass(0)
    expect(save).toHaveBeenLastCalledWith('boat.docks', expect.anything(), 4)
  })
})

describe('saying a line again', () => {
  const NEW = 'Home at last.'
  const rewrite = async (own = open()) => {
    await own.desk.voices.meet()
    own.desk.write('docks.a', 'en', NEW)
    own.desk.done()
    return own
  }

  it('says the words as they stand, hears them at once, and counts them', async () => {
    const { desk, ask, heard, pass } = await rewrite()
    expect(desk.voices.waiting(desk.moments).map((one) => [one.line, one.cost])).toEqual([
      ['docks.a', NEW.length],
      ['leaves.a', 'Off you go!'.length],
    ])
    await desk.sayAgain('docks.a')
    await pass(0)
    expect(ask).toHaveBeenCalledWith('boat.docks', 'docks.a', {
      id: 'call-1',
      language: 'en',
      words: NEW,
    })
    expect(heard()).toEqual([`/${fileOf('call-1')}`])
    expect(desk.get().notice).toBeNull()
    expect(desk.get().voice?.left).toBe(100 - NEW.length)
    expect(desk.voices.waiting(desk.moments).map((one) => one.line)).toEqual(['leaves.a'])
  })

  it('asks with the same id when no answer came, so that it is paid for once', async () => {
    const own = await rewrite()
    own.ask.mockResolvedValueOnce({
      ok: false,
      why: 'The studio could not be reached',
      isHeard: false,
    })
    await own.desk.sayAgain('docks.a')
    expect(own.desk.get().notice).toBe('Not said: The studio could not be reached')
    await own.desk.sayAgain('docks.a')
    await own.desk.sayAgain('docks.a')
    expect(own.ask.mock.calls.map(([, , { id }]) => id)).toEqual(['call-1', 'call-1', 'call-2'])
  })

  it('takes the recording again with its words, and today’s with the game’s', async () => {
    const { desk, words, ask } = await rewrite()
    await desk.sayAgain('docks.a')
    const [made] = desk.get().recordings
    desk.take('docks.a', null)
    expect(words()).toEqual([FIRST, SECOND])
    if (made !== undefined) desk.take('docks.a', made)
    expect(words()).toEqual([NEW, SECOND])
    desk.take('docks.a', null)
    desk.write('docks.a', 'en', NEW)
    desk.done()
    expect(desk.linesAt()[0]?.voices).toEqual({ en: made?.file })
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('leaves words alone that were written anew while it was said', async () => {
    const { desk, words, ask } = await rewrite()
    let answer: (said: SayAnswer) => void = () => undefined
    ask.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const saying = desk.sayAgain('docks.a')
    expect(desk.get().beingSaid.has('docks.a')).toBe(true)
    desk.write('docks.a', 'en', 'Dry land!')
    desk.done()
    answer({
      ok: true,
      recording: {
        id: 'call-1',
        line: 'docks.a',
        language: 'en',
        words: NEW,
        file: fileOf('call-1'),
      },
      left: 1,
    })
    await saying
    expect(words()[0]).toBe('Dry land!')
    expect(desk.voices.recordingsOf({ id: 'docks.a', was: [] })).toHaveLength(1)
    expect(desk.get().beingSaid.size).toBe(0)
  })

  it('goes through every line that waits, and stops at the first refusal', async () => {
    const { desk, ask } = await rewrite()
    ask.mockResolvedValueOnce({ ok: false, why: 'The voice is busy', isHeard: true })
    await desk.sayWaiting()
    expect(ask).toHaveBeenCalledTimes(1)
    await desk.sayWaiting()
    expect(ask.mock.calls.slice(1).map(([, line]) => line)).toEqual(['docks.a', 'leaves.a'])
    expect(desk.voices.waiting(desk.moments)).toEqual([])
  })

  it('says why it cannot be, before it is asked', async () => {
    const { desk } = await rewrite()
    expect(desk.voices.whyNot(100)).toBeNull()
    expect(desk.voices.whyNot(101)).toBe('only 100 characters left')
  })
})
