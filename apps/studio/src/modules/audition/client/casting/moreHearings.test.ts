// Rules: castings.md, Steering: the ten that were made from a sound are heard once they stand, and only once; without a
// judge the row stays as it is.
import { describe, expect, it, vi } from 'vitest'
import type { MadeSound } from '../../../../shared/audition/soundChoice'
import type { MoreHeard } from '../../../../shared/casting/moreHeard'
import { castingCallsOf } from './castingCalls.fixture'
import type { CastingCalls } from './castingClient'
import { fileOf } from './castingLine.fixture'
import { createMoreHearings } from './moreHearings'

const row = { id: 'row1', way: 'bend' as const, from: 'Rope on wood' }
const sounds: readonly MadeSound[] = [
  { id: 'row1.0', take: fileOf(1), name: 'Higher', semitones: 2, stretch: 1, row },
]
const done: MoreHeard = {
  state: 'done',
  why: null,
  sounds: [{ id: 'row1.0', fits: true, misses: null, heard: 'A rope.', change: null }],
}

const hearings = (change: Partial<CastingCalls> = {}, before: Record<string, string> = {}) => {
  let kept: Readonly<Record<string, string>> = before
  const waits: (() => void)[] = []
  const calls = castingCallsOf([], change)
  const page = { isSeen: true }
  const desk = createMoreHearings({
    calls,
    kept: {
      read: () => kept,
      write: (next) => {
        kept = next
      },
    },
    after: (_, run) => {
      waits.push(run)
      return () => undefined
    },
    isSeen: () => page.isSeen,
  })
  const pass = async () => {
    waits.shift()?.()
    await vi.waitFor(() => undefined)
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
  }
  return { desk, calls, waits, page, pass, kept: () => kept }
}

describe('ten more, heard', () => {
  it('are asked for once, as they are bent, and followed until the judge has said it', async () => {
    const moreHeard = vi
      .fn<CastingCalls['moreHeard']>()
      .mockResolvedValueOnce({ ok: true, value: { state: 'hearing', why: null, sounds: [] } })
      .mockResolvedValue({ ok: true, value: done })
    const { desk, calls, pass, kept } = hearings({ moreHeard })
    await desk.hear('boat.docks', sounds, true)
    await desk.hear('boat.docks', sounds, true)
    expect(calls.hearMore).toHaveBeenCalledTimes(1)
    expect(calls.hearMore).toHaveBeenCalledWith('boat.docks', [
      { id: 'row1.0', take: fileOf(1), semitones: 2, stretch: 1 },
    ])
    expect(desk.get()).toEqual({ row1: null })
    await pass()
    expect(desk.get()).toEqual({ row1: done })
    expect(kept()).toEqual({ row1: 'hearing' })
  })

  it('stay as they are without a judge, and when they stood there before', async () => {
    const { desk, calls } = hearings({ hearMore: async () => ({ ok: true, value: { id: null } }) })
    await desk.hear('boat.docks', sounds, true)
    expect(desk.get()).toEqual({})
    const older = hearings()
    await older.desk.hear('boat.docks', sounds, false)
    expect(older.calls.hearMore).not.toHaveBeenCalled()
    expect(calls.moreHeard).not.toHaveBeenCalled()
  })

  it('go on when the page is opened again, and are forgotten once the studio has let go of them', async () => {
    const again = hearings(
      { moreHeard: async () => ({ ok: true, value: done }) },
      { row1: 'before' },
    )
    await again.desk.hear('boat.docks', sounds, false)
    await again.pass()
    expect(again.calls.hearMore).not.toHaveBeenCalled()
    expect(again.desk.get()).toEqual({ row1: done })
    const error = { error: 'No such hearing', code: 'not_found' } as const
    const gone = hearings(
      { moreHeard: async () => ({ ok: false, status: 404, error }) },
      { row1: 'before' },
    )
    await gone.desk.hear('boat.docks', sounds, false)
    await gone.pass()
    expect(gone.desk.get()).toEqual({})
  })

  it('ask nothing while nobody sees the page', async () => {
    const { desk, calls, page, pass } = hearings()
    page.isSeen = false
    await desk.hear('boat.docks', sounds, true)
    await pass()
    expect(calls.moreHeard).not.toHaveBeenCalled()
  })
})
