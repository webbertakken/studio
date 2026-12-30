// Rules: worker-pool.md ("Liveness"): the alarm is the moment that the most silent session turns stale.
import { describe, expect, it, vi } from 'vitest'
import { STALE_AFTER_MS } from './liveness'
import { needsRearm, SWEEP_REARM_MS, SweepAlarm, sweepDeadline } from './sweepAlarm'

describe('sweepDeadline', () => {
  it('is the first moment past stale of the most silent session, wherever it stands', () => {
    expect(sweepDeadline([500, 200, 900], STALE_AFTER_MS)).toBe(200 + STALE_AFTER_MS + 1)
    expect(sweepDeadline([200, 500], STALE_AFTER_MS)).toBe(200 + STALE_AFTER_MS + 1)
    expect(sweepDeadline([0], STALE_AFTER_MS)).toBe(STALE_AFTER_MS + 1)
  })

  it('is none without a session', () => {
    expect(sweepDeadline([], STALE_AFTER_MS)).toBeNull()
  })
})

describe('needsRearm', () => {
  const DEADLINE = 1_000_000

  it.each([
    ['none is set', null, true],
    ['the set one comes too late', DEADLINE + 1, true],
    ['the set one is on time', DEADLINE, false],
    ['the set one is as early as allowed', DEADLINE - SWEEP_REARM_MS, false],
    ['the set one is earlier than that', DEADLINE - SWEEP_REARM_MS - 1, true],
  ])('says whether to write the alarm when %s', (_, scheduled, expected) => {
    expect(needsRearm(scheduled, DEADLINE)).toBe(expected)
  })
})

describe('SweepAlarm', () => {
  const alarmSetAt = (at: number | null) => {
    const storage = {
      getAlarm: vi.fn(async () => at),
      setAlarm: vi.fn(async (_at: number) => undefined),
    }
    return { storage, alarm: new SweepAlarm(storage) }
  }

  it('is written only when it is due for it, and read from storage once', async () => {
    const { storage, alarm } = alarmSetAt(null)

    await alarm.arm(100_000)
    await alarm.arm(100_000 + SWEEP_REARM_MS)
    await alarm.arm(100_001 + SWEEP_REARM_MS)

    expect(storage.setAlarm.mock.calls).toEqual([[100_000], [100_001 + SWEEP_REARM_MS]])
    expect(storage.getAlarm).toHaveBeenCalledTimes(1)
  })

  it('leaves one alone that an earlier instance set', async () => {
    const { storage, alarm } = alarmSetAt(100_000)

    await alarm.arm(100_000)

    expect(storage.setAlarm).not.toHaveBeenCalled()
  })

  it('is written anew once it fired', async () => {
    const { storage, alarm } = alarmSetAt(null)
    await alarm.arm(100_000)

    alarm.fired()
    await alarm.arm(100_000)

    expect(storage.setAlarm).toHaveBeenCalledTimes(2)
  })

  it('is not written without a deadline', async () => {
    const { storage, alarm } = alarmSetAt(null)

    await alarm.arm(null)

    expect(storage.setAlarm).not.toHaveBeenCalled()
  })
})
