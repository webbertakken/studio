// Rules: audition.md, Narration: what is written is saved as soon as the person stops, one writing is one step to undo,
// and nobody's words are lost.
import { describe, expect, it, vi } from 'vitest'
import type { ChosenScript, OpenGame } from '../../../../shared/audition/auditionApi'
import { docks, harbour, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import { Script, type ScriptChoice } from '../../../../shared/audition/scriptChoice'
import type { SaveAnswer } from '../soundsDesk'
import { createScriptDesk } from './scriptDesk'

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

const open = (scripts: Record<string, ChosenScript> = {}) => {
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may: 'chooses', pushedAt: null },
    sheet: readSheet({ moments: [spoken, lamp, farewell, harbour] }),
    files: { 'said/a.mp3': 'a', 'said/b.mp3': 'b' },
    takes: {},
    sounds: {},
    scripts,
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
  const desk = createScriptDesk(game, 'boat.docks', {
    ears: { play, hush: vi.fn() },
    urlOf: (file) => `/${file}`,
    save,
    look: theirs,
    now: () => clock,
    newId: () => 'new',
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
  return { desk, save, play, theirs, pass, words, heard, game }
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
      'boat.docks': { ...Script.leaveOut(Script.none, 'docks.a', true), revision: 1 },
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
      { id: 'docks.a', today: { en: FIRST }, isAdded: false },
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
