// Rules: audition.md, A casting on the page; Saying what is wanted: one look at a time and none while hidden, what stood
// there moves behind, a press asks once and says when it fails, and every refusal and wish can be taken back.
import { describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../../../client/api'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { castingCallsOf } from './castingCalls.fixture'
import type { CastingCalls } from './castingClient'
import { createCastingDesk } from './castingDesk'
import { castingLineOf, fileOf } from './castingLine.fixture'

const ok = <Value>(value: Value): ApiResult<Value> => ({ ok: true, value })
const cut: ApiResult<never> = {
  ok: false,
  status: 0,
  error: { error: 'The studio could not be reached', code: 'unavailable' },
}
const making = (change: Partial<CastingLine> = {}) =>
  castingLineOf({ state: 'making', secondsLeft: 200, endedAt: null, ...change })
const settle = async () => {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve()
}

const deskWith = (
  lines: readonly CastingLine[],
  change: Partial<CastingCalls> = {},
  subject: JudgeSubject = 'sound',
) => {
  let count = 0
  const calls = castingCallsOf(lines, change)
  const waits: { readonly after: number; readonly run: () => void }[] = []
  const steps: (() => void)[] = []
  const say = vi.fn()
  const page = { isSeen: true, told: () => {} }
  const desk = createCastingDesk(
    { subject, moment: 'boat.docks', lines, hasJudge: true },
    {
      calls,
      say,
      did: (_, back) => steps.push(back),
      nameOf: (moment) => moment,
      now: () => (count += 1),
      clock: () => new Date('2026-12-30T01:00:00.000Z'),
      after: (after, run) => {
        const wait = { after, run }
        waits.push(wait)
        return () => {
          if (waits.includes(wait)) waits.splice(waits.indexOf(wait), 1)
        }
      },
      isSeen: () => page.isSeen,
      onSeen: (told) => {
        page.told = told
        return () => {
          page.told = () => {}
        }
      },
    },
  )
  /** Lets the wait that stands pass; answers how long it was. */
  const pass = async () => {
    const wait = waits.shift()
    wait?.run()
    await settle()
    return wait?.after ?? null
  }
  return { desk, calls, waits, steps, say, page, pass }
}

describe('the songs of a game', () => {
  it('are cast and steered by themselves: what is said of its sounds is not heard here', async () => {
    const wish = { id: 'w', moment: null, madeAt: '2026-12-30T01:00:00.000Z' }
    const refusal = { moment: 'harbour', file: fileOf(1), name: 'Low Tide', why: null }
    const { desk } = deskWith(
      [],
      {
        wishes: async () =>
          ok({
            items: [
              { ...wish, words: 'less metal', subject: 'sound' },
              { ...wish, words: 'no drums', subject: 'music' },
            ],
            nextCursor: null,
          }),
        refusals: async () =>
          ok({
            items: [
              { ...refusal, subject: 'sound' },
              { ...refusal, file: fileOf(2), subject: 'music' },
            ],
            nextCursor: null,
          }),
      },
      'music',
    )
    desk.start()
    await settle()

    await desk.cast('harbour')

    expect(desk.get().wishes.map(({ words }) => words)).toEqual(['no drums'])
    expect(desk.refusalOf('harbour', fileOf(1))).toBeNull()
    expect(desk.refusalOf('harbour', fileOf(2))).not.toBeNull()
    expect(desk.get().newest.harbour).toMatchObject({
      subject: 'music',
      inFront: 5,
      wishes: ['no drums'],
    })
  })
})

describe('looking at what runs', () => {
  it('asks for one progress at a time, each second for the moment on the screen', async () => {
    const { desk, calls, pass, waits } = deskWith([making()])
    desk.start()
    expect(await pass()).toBe(1000)
    expect(await pass()).toBe(1000)
    expect(waits).toHaveLength(1)
    expect(calls.progress).toHaveBeenCalledTimes(2)
    expect(calls.newest).not.toHaveBeenCalled()
  })

  it('looks at the others now and then, and slower when none is on the screen', async () => {
    const { desk, calls, pass } = deskWith([
      making(),
      making({ id: 'lamp', moment: 'lamp.lit' }),
      making({ id: 'gull', moment: 'gull.calls' }),
    ])
    desk.start()
    for (let turn = 0; turn < 8; turn += 1) await pass()
    const asked = vi.mocked(calls.progress).mock.calls.map(([id]) => id)
    expect(asked.filter((id) => id === 'casting')).toHaveLength(6)
    expect(new Set(asked)).toEqual(new Set(['casting', 'lamp', 'gull']))
    desk.open('storm')
    expect(await pass()).toBe(3000)
  })

  it('looks at nothing while nothing runs, while nobody sees it, or once it is left', async () => {
    const still = deskWith([castingLineOf()])
    still.desk.start()
    expect(still.waits).toEqual([])
    const { desk, page, pass, waits } = deskWith([making()])
    const leave = desk.start()
    page.isSeen = false
    await pass()
    expect(waits).toEqual([])
    page.isSeen = true
    page.told()
    expect(waits.map(({ after }) => after)).toEqual([0])
    leave()
    expect(waits).toEqual([])
  })

  it('says that the connection is cut, looks slower and slower, and at once when it is back', async () => {
    const progress = vi.fn(async (): Promise<ApiResult<CastingLine>> => cut)
    const { desk, page, pass } = deskWith([making()], { progress })
    desk.start()
    await pass()
    expect(desk.get().isCut).toBe(true)
    const waited = [await pass(), await pass(), await pass(), await pass()]
    expect(waited).toEqual([2000, 4000, 8000, 15_000])
    progress.mockImplementation(async () => ok(making()))
    page.told()
    expect(await pass()).toBe(0)
    expect(desk.get().isCut).toBe(false)
  })

  it('says that another moment is cast, and nothing of the one on the screen', async () => {
    const { desk, pass, say } = deskWith([making({ id: 'lamp', moment: 'lamp.lit' })], {
      progress: async () => ok(castingLineOf({ id: 'lamp', moment: 'lamp.lit' })),
    })
    desk.start()
    await pass()
    expect(say).toHaveBeenCalledWith('“lamp.lit” is cast: 10 sounds of 24 that were good enough.')
    const here = deskWith([making()], { progress: async () => ok(castingLineOf()) })
    here.desk.start()
    await here.pass()
    expect(here.say).not.toHaveBeenCalled()
  })

  it('forgets a casting that is not there any more', async () => {
    const { desk, pass, waits } = deskWith([making()], {
      progress: async () => ({ ...cut, status: 404 }),
    })
    desk.start()
    await pass()
    expect(desk.get().newest).toEqual({})
    expect(waits).toEqual([])
  })
})

describe('casting', () => {
  it('puts the new one first and what stood there behind it', async () => {
    const { desk, calls } = deskWith([castingLineOf()])
    await desk.wish('boat.docks', 'drier', { name: 'Rope', prompt: 'A rope.' })
    expect(calls.begin).toHaveBeenCalledWith({
      moments: ['boat.docks'],
      from: { name: 'Rope', prompt: 'A rope.' },
      anew: true,
    })
    const { newest, earlier } = desk.get()
    expect(newest['boat.docks']).toMatchObject({ state: 'writing', wishes: ['drier'] })
    expect(earlier['boat.docks']?.map(({ id }) => id)).toEqual(['casting'])
  })

  it('asks once, however often it is pressed', async () => {
    const { desk, calls } = deskWith([])
    await Promise.all([desk.cast('boat.docks'), desk.cast('boat.docks')])
    expect(calls.begin).toHaveBeenCalledTimes(1)
    expect(desk.get().asking).toBeNull()
  })

  it('says so when it is refused, and casts nothing when the wish was not kept', async () => {
    const { desk, calls, say } = deskWith([], { wish: async () => cut })
    await desk.wish('boat.docks', 'drier')
    expect(calls.begin).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith('Not asked: The studio could not be reached. Press it again.')
  })

  it('shows what somebody else began meanwhile', async () => {
    const { desk } = deskWith([], {
      begin: async () => ok({ begun: [], running: ['boat.docks'] }),
      newest: async () =>
        ok({
          items: [making({ id: 'theirs' })],
          judges: { sound: true, music: true },
          nextCursor: null,
        }),
    })
    await desk.cast('boat.docks')
    expect(desk.get().newest['boat.docks']?.id).toBe('theirs')
  })

  it('stops all that run, and counts those that would not', async () => {
    const lines = [making(), making({ id: 'lamp', moment: 'lamp.lit' })]
    const { desk, say } = deskWith(lines, {
      stop: async (id) => (id === 'lamp' ? cut : ok(castingLineOf({ state: 'stopped' }))),
    })
    await desk.stopAll()
    expect(say).toHaveBeenCalledWith('1 of 2 castings stopped. Press it again for the others.')
    expect(desk.running().map(({ id }) => id)).toEqual(['lamp'])
  })

  it('keeps a wish for the game without casting anything', async () => {
    const { desk, calls } = deskWith([])
    expect(await desk.wishForGame('no bells', [])).toBe(0)
    expect(calls.wish).toHaveBeenCalledWith('no bells', null)
    expect(calls.begin).not.toHaveBeenCalled()
  })
})

describe('steering', () => {
  const rope = { file: fileOf(1), name: 'Rope on wood' }

  it('turns a sound down, changes why, and takes each step back', async () => {
    const { desk, calls, steps } = deskWith([castingLineOf()])
    desk.refuse('boat.docks', rope, 'ugly')
    desk.refuse('boat.docks', rope, 'tiring')
    desk.refuse('boat.docks', rope, 'tiring')
    await settle()
    expect(calls.refuse).toHaveBeenCalledTimes(2)
    expect(desk.refusalOf('boat.docks', rope.file)?.why).toBe('tiring')
    steps.pop()?.()
    await settle()
    expect(desk.refusalOf('boat.docks', rope.file)?.why).toBe('ugly')
    steps.pop()?.()
    await settle()
    expect(desk.refusalOf('boat.docks', rope.file)).toBeNull()
    expect(calls.forgive).toHaveBeenCalledTimes(1)
  })

  it('takes a refusal away again when it was not kept', async () => {
    const { desk, say } = deskWith([castingLineOf()], { refuse: async () => cut })
    desk.refuse('boat.docks', rope, 'ugly')
    await settle()
    expect(desk.refusalOf('boat.docks', rope.file)).toBeNull()
    expect(say).toHaveBeenCalledTimes(1)
  })

  it('takes a wish back, and asks it again when that is undone', async () => {
    const { desk, calls, steps } = deskWith([])
    await desk.wishForGame('no bells', [])
    const [wish] = desk.get().wishes
    if (wish !== undefined) await desk.takeBack(wish)
    expect(desk.get().wishes).toEqual([])
    steps.pop()?.()
    await settle()
    expect(calls.wish).toHaveBeenCalledTimes(2)
    expect(desk.get().wishes.map(({ words }) => words)).toEqual(['no bells'])
  })

  it('brings a take back once', async () => {
    const { desk } = deskWith([castingLineOf()])
    const whole = {
      ...castingLineOf(),
      brief: '',
      questions: [],
      judge: null,
      passes: [],
      takes: [],
    }
    await desk.rescue(whole, { id: '1a-1', file: fileOf(40) })
    await desk.rescue(whole, { id: '1a-1', file: fileOf(40) })
    expect(desk.get().back['boat.docks']).toEqual([`${'9'.repeat(64)}.wav`])
  })
})
