import { describe, expect, it } from 'vitest'
import {
  HEARTBEAT_PERSIST_INTERVAL_MS,
  heartbeatColumns,
  heartbeatFingerprint,
  heartbeatNeedsPersist,
  IDLE_AFTER_MS,
  STALE_AFTER_MS,
  workerLiveStatus,
} from './liveness'
import { capabilities } from './test/testHarness'

const NOW = 1_800_000_000_000

describe('workerLiveStatus', () => {
  it('is online up to 10 s after a heartbeat', () => {
    expect(workerLiveStatus(NOW - IDLE_AFTER_MS, NOW, false)).toBe('online')
  })

  it('is idle past 10 s without a job', () => {
    expect(workerLiveStatus(NOW - IDLE_AFTER_MS - 1_000, NOW, false)).toBe('idle')
  })

  it('stays online past 10 s while holding a job', () => {
    expect(workerLiveStatus(NOW - IDLE_AFTER_MS - 1_000, NOW, true)).toBe('online')
  })

  it('is offline past 30 s, job or not', () => {
    expect(workerLiveStatus(NOW - STALE_AFTER_MS - 1_000, NOW, true)).toBe('offline')
  })
})

describe('heartbeatColumns', () => {
  it('maps capabilities and the reported job to the worker row columns', () => {
    expect(
      heartbeatColumns(capabilities({ autoEnabled: false, autoUpdate: true }), 'job-1'),
    ).toMatchObject({
      machineName: 'rig',
      autoEnabled: 0,
      autoStart: 0,
      autoUpdate: 1,
      startMinimised: null,
      userPresence: null,
      supportedModels: '["synthetic"]',
      currentJobId: 'job-1',
    })
  })
})

describe('heartbeatNeedsPersist', () => {
  const fingerprint = heartbeatFingerprint(capabilities(), null)
  const persisted = { at: NOW, fingerprint, status: 'online' as const }

  it('writes when nothing was written yet', () => {
    expect(heartbeatNeedsPersist(null, { fingerprint, status: 'online' }, NOW)).toBe(true)
  })

  it('skips an unchanged heartbeat within the interval', () => {
    expect(heartbeatNeedsPersist(persisted, { fingerprint, status: 'online' }, NOW + 5_000)).toBe(
      false,
    )
  })

  it('writes when the capabilities change', () => {
    const changed = heartbeatFingerprint(capabilities({ userPresence: 'active' }), null)
    expect(
      heartbeatNeedsPersist(persisted, { fingerprint: changed, status: 'online' }, NOW + 5_000),
    ).toBe(true)
  })

  it('writes when the reported job changes', () => {
    const changed = heartbeatFingerprint(capabilities(), 'job-1')
    expect(
      heartbeatNeedsPersist(persisted, { fingerprint: changed, status: 'online' }, NOW + 5_000),
    ).toBe(true)
  })

  it('writes when the status changes', () => {
    expect(heartbeatNeedsPersist(persisted, { fingerprint, status: 'idle' }, NOW + 5_000)).toBe(
      true,
    )
  })

  it('writes once the interval has passed', () => {
    expect(
      heartbeatNeedsPersist(
        persisted,
        { fingerprint, status: 'online' },
        NOW + HEARTBEAT_PERSIST_INTERVAL_MS,
      ),
    ).toBe(true)
  })
})
