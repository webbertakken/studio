import { describe, expect, it } from 'vitest'
import {
  type Beside,
  causeOf,
  type FailedJob,
  type FailureGroup,
  groupFailures,
  machineOf,
  reportLines,
} from './failureReport'

const job = (overrides: Partial<FailedJob> = {}): FailedJob => ({
  id: 'song-1',
  gameId: 'poker',
  kind: 'music',
  model: 'ace-music-v1-flash',
  status: 'queued',
  attempts: 3,
  lastError: 'acemusic exited exit 1',
  updatedAt: '2026-12-25T01:42:00.000Z',
  machineName: 'desk',
  agentVersion: '0.4.59',
  nextUpdateCheck: 'up to date at 0.4.59',
  ...overrides,
})

describe('causeOf', () => {
  it('reads the same for one fault, whatever ids and numbers it names', () => {
    expect(causeOf('needs 22.00 GiB, 14.57 GiB free')).toBe(
      causeOf('needs 22.00 GiB, 13.1 GiB free'),
    )
    expect(causeOf('job eb904667-1682-4985-98b6-4d08ffd2eacf is gone')).toBe('job <id> is gone')
    expect(causeOf(null)).toBe('no reason given')
  })
})

describe('machineOf', () => {
  it('names the version that failed, and the one the machine runs now', () => {
    for (const nextUpdateCheck of [
      'up to date at 0.4.57',
      'update available 0.4.57 -> 0.4.58; applying',
      'update 0.4.57 -> 0.4.58 waits for the running job to end',
    ]) {
      expect(machineOf(job({ nextUpdateCheck }))).toBe('desk (failed on 0.4.57, now 0.4.59)')
    }
  })

  it('names one version while the machine still runs the one that failed', () => {
    expect(machineOf(job())).toBe('desk (0.4.59)')
  })

  it('never passes the version of now off as the one that failed', () => {
    for (const nextUpdateCheck of [null, 'check failed: no route to 10.0.0.1']) {
      expect(machineOf(job({ nextUpdateCheck }))).toBe('desk (now 0.4.59)')
    }
  })

  it('says when no machine, or no version, is known', () => {
    expect(machineOf(job({ machineName: null, agentVersion: null }))).toBe('no machine')
    expect(machineOf(job({ agentVersion: null, nextUpdateCheck: null }))).toBe(
      'desk (unknown version)',
    )
  })
})

describe('groupFailures', () => {
  it('puts jobs of one cause together, the latest cause first', () => {
    const groups = groupFailures([
      job(),
      job({ id: 'song-2', updatedAt: '2026-12-25T01:45:00.000Z', machineName: 'laptop' }),
      job({
        id: 'mesh-1',
        kind: 'mesh',
        status: 'failed',
        lastError: 'no such model',
        updatedAt: '2026-12-25T03:00:00.000Z',
      }),
    ])

    expect(groups.map((group) => [group.cause, group.jobs.length, group.waiting])).toEqual([
      ['no such model', 1, 0],
      ['acemusic exited exit 1', 2, 2],
    ])
    expect(groups[1]?.machines).toEqual(['laptop (0.4.59)', 'desk (0.4.59)'])
  })
})

describe('reportLines', () => {
  const beside: Beside = {
    logOf: (id) => [`log of ${id}`],
    doneSince: () => ({ count: 0, latest: null }),
  }

  it('says there is nothing to mend', () => {
    expect(reportLines([], beside)).toEqual(['No open failures.'])
  })

  it('names the cause, the machines, a job and what its machine logged', () => {
    const report = reportLines(groupFailures([job()]), beside).join('\n')
    expect(report).toContain('1. ace-music-v1-flash (music): 1 job, 1 tried again by the studio')
    expect(report).toContain('desk (0.4.59)')
    expect(report).toContain('acemusic exited exit 1')
    expect(report).toContain('log of song-1')
  })

  it('tells whether the model did a job since it last failed', () => {
    const groups = groupFailures([job()])
    const doneSince = ({ model, latest }: FailureGroup) =>
      model === 'ace-music-v1-flash' && latest === '2026-12-25T01:42:00.000Z'
        ? { count: 155, latest: '2026-12-28T21:49:36.023Z' }
        : { count: 0, latest: null }

    expect(reportLines(groups, { ...beside, doneSince })).toContain(
      '   since     155 jobs of this model done, the latest 2026-12-28T21:49:36.023Z',
    )
    expect(reportLines(groups, beside)).toContain('   since     no job of this model done')
  })
})
