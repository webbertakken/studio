// Rules: audition.md, Saving: a choice that did not get through goes again by itself until it stands in the
// studio, the page says so as long as it does not, and an answer that got lost never makes a choice somebody else's.
import { describe, expect, it, vi } from 'vitest'
import { createChoiceKeeper, type Kept, type NotSaved, type SaveAnswer } from './choiceKeeper'

type Choice = { readonly pool: readonly string[] }

const UNREACHABLE: SaveAnswer = { ok: false, status: 0, why: 'The studio could not be reached' }
const WAITS: NotSaved = { why: 'The studio could not be reached', isTriedAgain: true }
const REFUSED: NotSaved = { why: 'You may only listen', isTriedAgain: false }

const keeperOf = () => {
  let choices: Readonly<Record<string, Kept<Choice>>> = {}
  let notice: string | null = null
  let unsaved: NotSaved | null = null
  let clock = 0
  let waiting: { readonly at: number; readonly run: () => void }[] = []
  /** What stands in the studio, which counts a choice that comes twice once. */
  const stands = new Map<string, Kept<Choice>>()
  const keep = (moment: string, choice: Choice, revision: number): SaveAnswer => {
    const there = stands.get(moment) ?? { pool: [], revision: 0 }
    const isRepeated = there.revision === revision + 1 && String(there.pool) === String(choice.pool)
    if (there.revision !== revision && !isRepeated)
      return { ok: false, status: 409, why: 'Somebody chose here since; look again' }
    stands.set(moment, { ...choice, revision: revision + 1 })
    return { ok: true, revision: revision + 1 }
  }
  const save = vi.fn(async (moment: string, choice: Choice, revision: number) =>
    keep(moment, choice, revision),
  )
  const meanwhile = vi.fn(async (moment: string) => {
    const kept = stands.get(moment)
    return kept === undefined ? null : { kept, isToSave: false }
  })
  const keeper = createChoiceKeeper<Choice>({
    get: () => choices,
    set: (change) => {
      choices = change.choices
      if (change.notice !== undefined) notice = change.notice
    },
    unsaved: (now) => {
      unsaved = now
    },
    none: { pool: [], revision: 0 },
    bare: ({ pool }) => ({ pool }),
    save,
    meanwhile,
    clash: 'Somebody else chose here.',
    after: (milliseconds, run) => {
      const one = { at: clock + milliseconds, run }
      waiting = [...waiting, one]
      return () => {
        waiting = waiting.filter((other) => other !== one)
      }
    },
  })
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve))
  return {
    keeper,
    save,
    keep,
    meanwhile,
    settled,
    stands: (moment: string) => stands.get(moment)?.pool,
    said: () => ({ notice, unsaved }),
    waits: () => waiting.map(({ at }) => at - clock),
    pass: async (milliseconds: number) => {
      clock += milliseconds
      const due = waiting.filter((one) => one.at <= clock)
      waiting = waiting.filter((one) => one.at > clock)
      for (const one of due) one.run()
      await settled()
    },
  }
}

describe('a choice that did not get through', () => {
  it('goes again by itself until it stands in the studio', async () => {
    const { keeper, save, settled, pass, stands, said, waits } = keeperOf()
    save.mockResolvedValueOnce(UNREACHABLE).mockResolvedValueOnce(UNREACHABLE)
    keeper.step('docks', { pool: ['a'] })
    await settled()
    expect([stands('docks'), said().unsaved, waits()]).toEqual([undefined, WAITS, [1000]])
    await pass(1000)
    expect([stands('docks'), said().unsaved, waits()]).toEqual([undefined, WAITS, [2000]])
    await pass(2000)
    expect([stands('docks'), said().unsaved, waits()]).toEqual([['a'], null, []])
  })

  it('waits 15 seconds at most between two tries', async () => {
    const { keeper, save, settled, pass, waits } = keeperOf()
    save.mockResolvedValue(UNREACHABLE)
    keeper.step('docks', { pool: ['a'] })
    await settled()
    const waited: number[] = []
    for (let tries = 0; tries < 7; tries += 1) {
      const [wait = 0] = waits()
      waited.push(wait)
      await pass(wait)
    }
    expect(waited).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000, 15_000])
  })

  it('is said to be unsaved however much is chosen elsewhere', async () => {
    const { keeper, save, settled, said } = keeperOf()
    save.mockResolvedValue(UNREACHABLE)
    keeper.step('docks', { pool: ['a'] })
    keeper.step('lamp', { pool: ['b'] })
    await settled()
    expect(said()).toEqual({ notice: null, unsaved: WAITS })
  })

  it('goes at once when another gets through, as the studio answers again', async () => {
    const { keeper, save, settled, stands, said, waits } = keeperOf()
    save.mockResolvedValueOnce(UNREACHABLE)
    keeper.step('docks', { pool: ['a'] })
    await settled()
    keeper.step('lamp', { pool: ['b'] })
    await settled()
    expect([stands('docks'), stands('lamp'), said().unsaved, waits()]).toEqual([
      ['a'],
      ['b'],
      null,
      [],
    ])
  })

  it('has one try to come, however often it was changed meanwhile', async () => {
    const { keeper, save, settled, waits } = keeperOf()
    save.mockResolvedValue(UNREACHABLE)
    keeper.step('docks', { pool: ['a'] })
    keeper.step('docks', { pool: ['a', 'b'] })
    keeper.step('docks', { pool: ['b'] })
    await settled()
    expect(waits()).toHaveLength(1)
  })

  it('is sent once when several go again together', async () => {
    const { keeper, save, settled, pass, said } = keeperOf()
    const moments = ['docks', 'lamp', 'storm', 'quay']
    for (const moment of moments) {
      save.mockResolvedValueOnce(UNREACHABLE)
      keeper.step(moment, { pool: ['a'] })
    }
    await settled()
    save.mockClear()
    await pass(1000)
    expect([save.mock.calls.map(([moment]) => moment), said().unsaved]).toEqual([moments, null])
  })

  it.each([408, 429, 500, 503])('goes again after an answer of %i', async (status) => {
    const { keeper, save, settled, pass, stands } = keeperOf()
    save.mockResolvedValueOnce({ ok: false, status, why: 'The studio is busy' })
    keeper.step('docks', { pool: ['a'] })
    await settled()
    await pass(1000)
    expect(stands('docks')).toEqual(['a'])
  })

  it('is not sent again when the studio refused it, and is said to be unsaved until it is', async () => {
    const { keeper, save, settled, said, waits, stands } = keeperOf()
    save.mockResolvedValueOnce({ ok: false, status: 403, why: 'You may only listen' })
    keeper.step('docks', { pool: ['a'] })
    await settled()
    expect([said().unsaved, waits()]).toEqual([REFUSED, []])
    keeper.step('lamp', { pool: ['b'] })
    await settled()
    expect(said().unsaved).toEqual(REFUSED)
    keeper.step('docks', { pool: ['a', 'c'] })
    await settled()
    expect([said().unsaved, stands('docks')]).toEqual([null, ['a', 'c']])
  })

  it('is told ahead of one that only waits, as only the person can mend it', async () => {
    const { keeper, save, settled, said } = keeperOf()
    save.mockImplementation(async (moment) =>
      moment === 'docks' ? UNREACHABLE : { ok: false, status: 403, why: REFUSED.why },
    )
    keeper.step('docks', { pool: ['a'] })
    await settled()
    expect(said().unsaved).toEqual(WAITS)
    keeper.step('lamp', { pool: ['b'] })
    await settled()
    expect(said().unsaved).toEqual(REFUSED)
  })
})

describe('an answer that got lost', () => {
  const landed = () => {
    const own = keeperOf()
    own.save.mockImplementationOnce(async (moment, choice, revision) => {
      own.keep(moment, choice, revision)
      return UNREACHABLE
    })
    return own
  }

  it('leaves the choice the person’s own, with its steps back', async () => {
    const { keeper, settled, pass, said, meanwhile } = landed()
    keeper.step('docks', { pool: ['a'] })
    await settled()
    await pass(1000)
    expect(said()).toEqual({ notice: null, unsaved: null })
    expect(meanwhile).not.toHaveBeenCalled()
    expect([keeper.choiceAt('docks'), keeper.canUndo()]).toEqual([{ pool: ['a'] }, true])
  })

  it('is asked for again before anything newer goes, so that the newer one stands', async () => {
    const { keeper, save, settled, said, stands, waits } = landed()
    keeper.step('docks', { pool: ['a'] })
    await settled()
    keeper.step('docks', { pool: ['a', 'b'] })
    await settled()
    expect(save.mock.calls.map(([, { pool }, revision]) => [pool, revision])).toEqual([
      [['a'], 0],
      [['a'], 0],
      [['a', 'b'], 1],
    ])
    expect([stands('docks'), said(), waits()]).toEqual([
      ['a', 'b'],
      { notice: null, unsaved: null },
      [],
    ])
  })
})

describe('a choice that somebody else made first', () => {
  it('stands, also when it could only be looked at later', async () => {
    const { keeper, keep, meanwhile, settled, pass, said } = keeperOf()
    keep('docks', { pool: ['theirs'] }, 0)
    meanwhile.mockResolvedValueOnce(null)
    keeper.step('docks', { pool: ['mine'] })
    await settled()
    expect(said().unsaved).toEqual({
      why: 'Somebody chose here since; look again',
      isTriedAgain: true,
    })
    expect(keeper.choiceAt('docks')).toEqual({ pool: ['mine'] })
    await pass(1000)
    expect(said()).toEqual({ notice: 'Somebody else chose here.', unsaved: null })
    expect([keeper.choiceAt('docks'), keeper.canUndo()]).toEqual([{ pool: ['theirs'] }, false])
  })
})
