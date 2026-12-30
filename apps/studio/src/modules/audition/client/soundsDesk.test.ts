// Rules: audition.md, Sounds: a press plays at once and takes in hand, `Space` plays all, one key keeps what is heard,
// `Enter` settles and goes on, every step can be taken back, and each choice is saved as it is made.
import { describe, expect, it, vi } from 'vitest'
import type { OpenGame } from '../../../shared/audition/auditionApi'
import { readSheet } from '../../../shared/audition/harbourLights.fixture'
import { SoundChoice } from '../../../shared/audition/soundChoice'
import type { SaveAnswer } from './choiceKeeper'
import { type Board, createSoundsDesk } from './soundsDesk'

const file = (letter: string, index: number) =>
  `${String(index).padStart(2, '0')}${letter.repeat(62)}.wav`
const takes = (letter: string, count: number) =>
  Array.from({ length: count }, (_, place) => ({
    place,
    name: `${letter}${place}`,
    prompt: `the words of ${letter}${place}. TrackType: SFX`,
    model: 'stable-audio-3-small-sfx',
    seed: place,
    file: file(letter, place),
  }))

const gameOf = (over: Partial<OpenGame> = {}): OpenGame => {
  return {
    game: { id: 'g', name: 'Harbour Lights', may: 'owns', pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet: readSheet(),
    files: {},
    takes: { 'boat.docks': takes('a', 30), 'lamp.lit': takes('b', 30) },
    sounds: {},
    scripts: {},
    recordings: [],
    songs: {},
    music: {},
    ...over,
  }
}

const deskOf = (game = gameOf(), board: () => Board | null = () => null) => {
  let clock = 0
  let ids = 0
  let waiting: { readonly at: number; readonly run: () => void }[] = []
  const revisions = new Map<string, number>()
  const save = vi.fn(
    async (moment: string, _choice: SoundChoice, _revision: number): Promise<SaveAnswer> => {
      const revision = (revisions.get(moment) ?? 0) + 1
      revisions.set(moment, revision)
      return { ok: true, revision }
    },
  )
  const play = vi.fn(async (_voice: { readonly url: string }) => 0.5)
  const look = vi.fn(async (): Promise<OpenGame | null> => null)
  const world = {
    ears: { play, hush: vi.fn() },
    urlOf: (name: string) => `/f/${name}`,
    save,
    look,
    now: () => clock,
    clock: () => 1_000 + clock + ids,
    newId: () => `row${(ids += 1)}`,
    board,
    after: (milliseconds: number, run: () => void) => {
      const one = { at: clock + milliseconds, run }
      waiting = [...waiting, one]
      return () => {
        waiting = waiting.filter((other) => other !== one)
      }
    },
  }
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve))
  const pass = async (milliseconds: number) => {
    clock += milliseconds
    const due = waiting.filter((one) => one.at <= clock)
    waiting = waiting.filter((one) => one.at > clock)
    for (const one of due) one.run()
    await settled()
  }
  const desk = createSoundsDesk(game, 'boat.docks', world)
  const names = () => desk.choiceAt(desk.get().moment).pool.map((one) => one.name)
  return { desk, world, save, play, look, pass, settled, names }
}

describe('a press on a sound', () => {
  it('plays it at once, takes it in hand and marks it as heard', async () => {
    const { desk, play, settled } = deskOf()
    desk.press(desk.thirty()[3])
    await settled()
    expect(play).toHaveBeenCalledWith({
      url: `/f/${file('a', 3)}`,
      semitones: 0,
      stretch: 1,
      gain: 1,
    })
    expect(desk.get()).toMatchObject({ hand: { name: 'a3' }, sounding: { seconds: 0.5 } })
    expect(desk.get().heard.has(`boat.docks/${file('a', 3)}`)).toBe(true)
  })

  it('shows the words a person reads, and keeps them whole for the model', () => {
    const { desk } = deskOf()
    desk.press(desk.thirty()[3])
    expect(desk.thirty()[3]?.words).toBe('the words of a3.')
    expect(desk.source()?.prompt).toBe('the words of a3. TrackType: SFX')
  })

  it('says so when a sound cannot be loaded', async () => {
    const { desk, play, settled } = deskOf()
    play.mockResolvedValueOnce(0)
    desk.press(desk.thirty()[0])
    await settled()
    expect(desk.get().notice).toBe('This sound could not be loaded. Press it again.')
    expect(desk.get().sounding).toBeNull()
  })
})

describe('playing all', () => {
  it('goes through the thirty in reading order, and ends by itself', async () => {
    const { desk, play, pass } = deskOf(gameOf({ takes: { 'boat.docks': takes('a', 3) } }))
    desk.all()
    for (let turn = 0; turn < 5; turn += 1) await pass(1000)
    expect(play.mock.calls.map(([voice]) => voice.url)).toEqual(
      [0, 1, 2].map((at) => `/f/${file('a', at)}`),
    )
    expect(desk.get().isPlayingAll).toBe(false)
  })

  it('holds, and goes on from the sound in hand', async () => {
    const { desk, play, pass } = deskOf()
    desk.all()
    await pass(0)
    desk.all()
    await pass(5000)
    expect(play).toHaveBeenCalledTimes(1)
    desk.all()
    await pass(0)
    expect(desk.get().hand?.name).toBe('a1')
  })

  it('takes a key that comes just after a sound began to mean the one before it', async () => {
    const { desk, pass, names } = deskOf()
    desk.all()
    await pass(0)
    await pass(820)
    expect(desk.get().hand?.name).toBe('a1')
    desk.pool()
    expect(names()).toEqual(['a0'])
    await pass(300)
    desk.pool()
    expect(names()).toEqual(['a0', 'a1'])
  })
})

describe('the choice of a moment', () => {
  it('is saved as it is made, one after the other, each with the revision before it', async () => {
    const { desk, save, settled } = deskOf()
    desk.press(desk.thirty()[0])
    desk.pool()
    desk.press(desk.thirty()[1])
    desk.pool()
    await settled()
    expect(save.mock.calls.map(([, choice, revision]) => [choice.pool.length, revision])).toEqual([
      [expect.any(Number), 0],
      [2, 1],
    ])
  })

  it('gives way to what somebody else chose first, and says so', async () => {
    const { desk, save, look, settled, names } = deskOf()
    const theirs = {
      ...SoundChoice.none,
      revision: 4,
      pool: [{ id: 'x', take: file('a', 9), name: 'a9', semitones: 0, stretch: 1, gain: 1 }],
    }
    save.mockResolvedValueOnce({ ok: false, status: 409, why: 'Somebody chose here since' })
    look.mockResolvedValueOnce(gameOf({ sounds: { 'boat.docks': theirs } }))
    desk.press(desk.thirty()[0])
    desk.pool()
    await settled()
    expect(names()).toEqual(['a9'])
    expect(desk.get().notice).toBe('Somebody else chose here meanwhile. This is their choice.')
    expect(desk.canUndo()).toBe(false)
  })

  it('stays on the screen when it could not be saved, and goes along with the next', async () => {
    const { desk, save, settled, names } = deskOf()
    save.mockResolvedValueOnce({ ok: false, status: 0, why: 'The studio could not be reached' })
    desk.press(desk.thirty()[0])
    desk.pool()
    await settled()
    expect(names()).toEqual(['a0'])
    const waits = 'Not saved yet, and tried again by itself: The studio could not be reached'
    expect(desk.get().unsaved).toBe(waits)
    desk.open('lamp.lit')
    expect(desk.get().unsaved).toBe(waits)
    desk.open('boat.docks')
    desk.press(desk.thirty()[1])
    desk.pool()
    await settled()
    // What was sent may have landed, so it goes again first, and the newer choice on top of it.
    expect(save.mock.calls.map(([, { pool }, revision]) => [pool.length, revision])).toEqual([
      [1, 0],
      [1, 0],
      [2, 1],
    ])
    expect(desk.get().unsaved).toBeNull()
  })

  it('never holds today’s sound, which the game has already', async () => {
    const { desk, names } = deskOf()
    desk.press({
      id: 'today',
      kind: 'today',
      file: 'x',
      name: 'Today’s sound',
      words: '',
      semitones: 0,
      stretch: 1,
    })
    desk.pool()
    desk.bendTen(0.5)
    expect([names(), desk.more()]).toEqual([[], []])
  })
})

describe('refining', () => {
  it('goes from a sound to one of its ten and on, each row knowing what it came from', () => {
    const { desk } = deskOf()
    desk.press(desk.thirty()[0])
    for (let step = 0; step < 12; step += 1) {
      desk.bendTen(0)
      const [latest] = desk.rows()
      desk.press(desk.more().find((one) => one.id === `${latest?.id}.0`))
    }
    expect(desk.more()).toHaveLength(120)
    expect(desk.get().notice).toBeNull()
    const [latest, before] = desk.rows()
    expect(latest).toMatchObject({
      way: 'bend',
      far: 0,
      from: 'a0, higher',
      source: { semitones: 11 },
    })
    expect(before).toMatchObject({ source: { semitones: 10 } })
    expect(desk.sourceOf(latest!)).toMatchObject({ file: file('a', 0), semitones: 11 })
  })

  it('goes on from the sound as the sliders have it', () => {
    const { desk } = deskOf()
    desk.press(desk.thirty()[0])
    desk.bend({ semitones: -4 })
    desk.bend({ stretch: 1.5 })
    expect(desk.begin('again', 0.4)).toMatchObject({
      source: { take: file('a', 0), semitones: -4, stretch: 1.5 },
      far: 0.4,
    })
  })

  it('walks the page as it stands: the thirty, then the latest row, its source before its ten', async () => {
    const { desk } = deskOf()
    desk.press(desk.thirty()[1])
    desk.bendTen(0.2)
    desk.bendTen(0.6)
    const [latest, older] = desk.rows()
    const hand = () => desk.get().hand?.id
    desk.press(desk.thirty().at(-1))
    desk.walk(1)
    expect(hand()).toBe(`${latest?.id}.0`)
    desk.press(desk.sourceOf(older!))
    desk.walk(1)
    expect(hand()).toBe(`${older?.id}.0`)
    desk.press(desk.sourceOf(older!))
    desk.walk(-1)
    expect(hand()).toBe(`${latest?.id}.9`)
  })
})

describe('settling', () => {
  it('goes on to the next moment that is open and has sounds', () => {
    const { desk } = deskOf()
    desk.press(desk.thirty()[0])
    desk.pool()
    expect(desk.settle()).toBe('lamp.lit')
    expect(desk.choiceAt('boat.docks').settled).toBe(true)
    desk.open('lamp.lit')
    desk.press(desk.thirty()[0])
    desk.pool()
    expect(desk.settle()).toBeNull()
  })

  it('passes a moment by that holds nothing: what was heard last is no choice', () => {
    const { desk, save } = deskOf()
    desk.press(desk.thirty()[0])
    expect(desk.settle()).toBe('lamp.lit')
    expect(desk.choiceAt('boat.docks').settled).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('goes only to a moment that waits, and knows the one before and after', () => {
    const { desk } = deskOf()
    expect(desk.settle(() => false)).toBeNull()
    expect([desk.neighbour(-1), desk.neighbour(1)]).toEqual([null, 'lamp.lit'])
  })
})

describe('the ten of a casting', () => {
  const found = Array.from({ length: 12 }, (_, index) => ({
    ...takes('c', 1)[0]!,
    file: file('c', index),
    name: `c${index}`,
  }))
  const files = found.map((one) => one.file)
  const cast = (change: Partial<Board> = {}) => {
    const board = { ten: files.slice(0, 3), earlier: [], back: [], hasThirty: false, ...change }
    const made = deskOf(gameOf(), () => board)
    made.desk.know('boat.docks', found)
    return made
  }
  const ids = (desk: ReturnType<typeof deskOf>['desk']) => desk.groups().map(({ id }) => id)

  it('stand first, then the rows made here, what was brought back, the tens before and the thirty', () => {
    const { desk } = cast({
      back: files.slice(3, 4),
      earlier: [{ id: 'older', files: files.slice(4, 6) }],
      hasThirty: true,
    })
    desk.press(desk.groups()[0]?.sounds[0])
    desk.bendTen(0.2)
    expect(ids(desk)).toEqual(['ten', 'row1', 'back', 'older', 'thirty'])
    expect(ids(cast().desk)).toEqual(['ten'])
    expect(ids(deskOf().desk)).toEqual(['thirty'])
  })

  it('are played in turn and no further, and say when they are through', async () => {
    const { desk, play, pass, settled } = cast({
      earlier: [{ id: 'older', files: files.slice(4, 6) }],
    })
    desk.all()
    await settled()
    for (let turn = 0; turn < 5; turn += 1) await pass(1_000)
    expect(play).toHaveBeenCalledTimes(3)
    expect(desk.get()).toMatchObject({ isThrough: true, isPlayingAll: false })
    desk.all()
    await settled()
    expect(desk.get().hand?.name).toBe('c0')
    expect(desk.get().isThrough).toBe(false)
  })

  it('leave a row below to be played by itself, from its sound in hand on', async () => {
    const { desk, pass, settled } = cast({ earlier: [{ id: 'older', files: files.slice(4, 7) }] })
    desk.press(desk.groups()[1]?.sounds[0])
    desk.all()
    await settled()
    expect(desk.get().hand?.name).toBe('c5')
    for (let turn = 0; turn < 4; turn += 1) await pass(1_000)
    expect(desk.get()).toMatchObject({ isThrough: false, isPlayingAll: false })
    expect(desk.get().hand?.name).toBe('c6')
  })

  it('leave out what the page has not learned', () => {
    const { desk } = cast({ ten: [files[0]!, file('z', 1)] })
    expect(desk.groups()[0]?.sounds).toHaveLength(1)
  })

  it('has a step that is no choice taken back in its turn', () => {
    const { desk, names } = cast()
    desk.press(desk.groups()[0]?.sounds[0])
    desk.pool()
    const back = vi.fn()
    desk.did('boat.docks', back)
    expect(desk.undo()).toBe('boat.docks')
    expect(back).toHaveBeenCalledTimes(1)
    expect(names()).toEqual(['c0'])
    desk.undo()
    expect(names()).toEqual([])
  })
})

describe('taking a step back', () => {
  it('goes back in the moment it was made in, and is saved as well', async () => {
    const { desk, save, settled } = deskOf()
    desk.press(desk.thirty()[0])
    desk.pool()
    desk.open('lamp.lit')
    expect(desk.undo()).toBe('boat.docks')
    expect(desk.choiceAt('boat.docks').pool).toEqual([])
    await settled()
    expect(save).toHaveBeenLastCalledWith('boat.docks', SoundChoice.none, 1)
    expect(desk.undo()).toBeNull()
  })
})

describe('a sound that was just made from another', () => {
  const made = {
    take: file('c', 30),
    id: 'row9.0',
    name: 'Oar on a rail',
    semitones: 0,
    stretch: 1,
    row: { id: 'row9', way: 'words' as const, from: 'a0' },
  }
  const take = { ...takes('c', 31)[30]!, prompt: 'an oar. TrackType: SFX' }

  it('stands under the thirty with its words, is saved, and is no step to take back', async () => {
    const { desk, save, settled } = deskOf()
    desk.press(desk.thirty()[0])
    desk.pool()
    desk.arrive('boat.docks', made, take)
    expect(desk.more()).toMatchObject([{ name: 'Oar on a rail', words: 'an oar.' }])
    expect(desk.thirty()).toHaveLength(30)
    desk.undo()
    expect(desk.choiceAt('boat.docks')).toMatchObject({ pool: [], more: [made] })
    await settled()
    expect(save.mock.calls.at(-1)?.[1].more).toEqual([made])
  })

  it('stands beside what somebody else chose meanwhile', async () => {
    const { desk, save, look, settled, names } = deskOf()
    const theirs = {
      ...SoundChoice.none,
      revision: 4,
      pool: [{ id: 'x', take: file('a', 9), name: 'a9', semitones: 0, stretch: 1, gain: 1 }],
    }
    save.mockResolvedValueOnce({ ok: false, status: 409, why: 'Somebody chose here since' })
    look.mockResolvedValueOnce(gameOf({ sounds: { 'boat.docks': theirs } }))
    desk.arrive('boat.docks', made, take)
    await settled()
    expect([names(), desk.more().map((one) => one.name)]).toEqual([['a9'], ['Oar on a rail']])
    expect(save.mock.calls.at(-1)?.slice(1)).toEqual([expect.objectContaining({ more: [made] }), 4])
  })

  it('stays in the pool, and can be heard there, when its row is cleared', async () => {
    const { desk, play, settled } = deskOf()
    desk.arrive('boat.docks', made, take)
    desk.press(desk.more()[0])
    desk.pool()
    desk.clearRow('row9')
    expect(desk.more()).toEqual([])
    desk.hear(desk.choiceAt('boat.docks').pool[0]!)
    await settled()
    expect(play).toHaveBeenLastCalledWith(expect.objectContaining({ url: `/f/${made.take}` }))
  })
})
