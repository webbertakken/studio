import type { SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { migratedDatabase } from '../src/server/test/migratedDatabase'
import {
  groupLogLines,
  type LogLines,
  logReport,
  logSearchOf,
  logSearchQuery,
} from './workerLogReport'

const NOW = new Date('2026-12-28T08:00:00.000Z')

const lines = (overrides: Partial<LogLines> = {}): LogLines => ({
  machineName: 'desk',
  agentVersion: '0.4.76',
  level: 'warn',
  category: 'ws',
  lines: 1,
  first: '2026-12-27T09:50:20.000Z',
  latest: '2026-12-27T09:50:57.000Z',
  example: 'disconnected; reconnect attempt 1 in 1000ms',
  ...overrides,
})

describe('logSearchOf', () => {
  it('takes the warnings and errors of the last three days when nothing is asked', () => {
    expect(logSearchOf([], NOW)).toEqual({
      since: '2026-12-25T08:00:00.000Z',
      levels: ['warn', 'error'],
      text: '',
    })
  })

  it('takes a moment, a level with all that is worse, and words', () => {
    const args = ['--since', '2026-12-26T12:30', '--level', 'info', '--text', 'reading song']
    expect(logSearchOf(args, NOW)).toEqual({
      since: '2026-12-26T12:30:00.000Z',
      levels: ['info', 'warn', 'error'],
      text: 'reading song',
    })
    expect(logSearchOf(['--since', '2026-12-26'], NOW).since).toBe('2026-12-26T00:00:00.000Z')
    expect(logSearchOf(['--since', '2026-12-26T12:30+01:00'], NOW).since).toBe(
      '2026-12-26T11:30:00.000Z',
    )
  })

  it('refuses what it cannot read, and more than a week', () => {
    expect(() => logSearchOf(['--since', 'yesterday'], NOW)).toThrow('--since')
    expect(() => logSearchOf(['--level', 'loud'], NOW)).toThrow('--level')
    expect(() => logSearchOf(['--machine', 'desk'], NOW)).toThrow('--machine')
    expect(() => logSearchOf(['--since', '2026-12-21T07:59'], NOW)).toThrow('7 days')
    expect(logSearchOf(['--since', '2026-12-21T08:00'], NOW).since).toBe('2026-12-21T08:00:00.000Z')
  })
})

describe('logSearchQuery', () => {
  const logged = (
    entries: readonly (readonly [worker: string, ts: string, level: string, message: string])[],
  ) => {
    const { sqlite } = migratedDatabase()
    const insert = sqlite.prepare(
      `INSERT INTO workerLogs (workerId, ts, level, category, message) VALUES (?, ?, ?, 'ws', ?)`,
    )
    for (const entry of entries) insert.run(...entry)
    return sqlite
  }
  const found = (sqlite: ReturnType<typeof logged>, args: readonly string[]) => {
    const { sql, params } = logSearchQuery(logSearchOf(args, NOW))
    return sqlite.prepare(sql).all(...(params as SQLInputValue[]))
  }

  it('finds the lines of every machine since a moment, one that was removed too', () => {
    const sqlite = logged([
      ['a', '2026-12-27T09:00:00.000Z', 'warn', 'disconnected; attempt 1'],
      ['a', '2026-12-27T10:00:00.000Z', 'warn', 'disconnected; attempt 1'],
      ['a', '2026-12-01T10:00:00.000Z', 'warn', 'disconnected; attempt 1'],
      ['b', '2026-12-27T11:00:00.000Z', 'info', 'up to date'],
      ['c', '2026-12-27T12:00:00.000Z', 'error', 'dispatch failed'],
    ])

    expect(found(sqlite, [])).toMatchObject([
      { machineName: null, level: 'error', lines: 1, example: 'dispatch failed' },
      {
        level: 'warn',
        lines: 2,
        first: '2026-12-27T09:00:00.000Z',
        latest: '2026-12-27T10:00:00.000Z',
      },
    ])
  })

  it('finds words whatever their capitals, and reads % and _ as themselves', () => {
    const sqlite = logged([
      ['a', '2026-12-27T09:00:00.000Z', 'warn', 'Reading song 1'],
      ['a', '2026-12-27T09:00:01.000Z', 'warn', 'at 100% of vram_gb'],
    ])

    expect(found(sqlite, ['--text', 'reading SONG'])).toHaveLength(1)
    expect(found(sqlite, ['--text', '100%'])).toHaveLength(1)
    expect(found(sqlite, ['--text', 'r%g'])).toHaveLength(0)
  })

  it('counts lines that name different jobs together, and keeps their reasons apart', () => {
    const sqlite = logged([])
    const insert = sqlite.prepare(
      `INSERT INTO workerLogs (workerId, jobId, ts, level, category, message)
       VALUES ('a', ?, '2026-12-27T09:00:00.000Z', 'warn', 'ws', ?)`,
    )
    insert.run('job-1', 'rejecting offer job-1: busy')
    insert.run('job-2', 'rejecting offer job-2: busy')
    insert.run('job-2', 'rejecting offer job-2: paused')

    const counted = found(sqlite, []).map(({ lines, example }) => [example, lines])
    expect(Object.fromEntries(counted)).toEqual({
      'rejecting offer <id>: busy': 2,
      'rejecting offer <id>: paused': 1,
    })
  })

  it('never reads the whole log, which would make the queue wait', () => {
    const { sql, params } = logSearchQuery(logSearchOf(['--text', 'song'], NOW))
    const plan = logged([])
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...(params as SQLInputValue[]))
      .map(({ detail }) => String(detail))

    expect(plan.filter((step) => /SCAN (?:l|workerLogs)\b/u.test(step))).toEqual([])
    expect(plan).toContainEqual(
      expect.stringContaining('idx_workerLogs_workerId_ts (workerId=? AND ts>?)'),
    )
  })
})

describe('groupLogLines', () => {
  it('puts lines that differ in ids and numbers together, the most frequent first', () => {
    const groups = groupLogLines([
      lines({ lines: 2 }),
      lines({
        lines: 3,
        machineName: 'laptop',
        first: '2026-12-26T01:00:00.000Z',
        latest: '2026-12-28T01:00:00.000Z',
        example: 'disconnected; reconnect attempt 2 in 2000ms',
      }),
      lines({ lines: 9, level: 'error', example: 'dispatch failed' }),
    ])

    expect(groups).toEqual([
      {
        level: 'error',
        category: 'ws',
        lines: 9,
        machines: ['desk (now 0.4.76)'],
        first: '2026-12-27T09:50:20.000Z',
        latest: '2026-12-27T09:50:57.000Z',
        example: 'dispatch failed',
      },
      {
        level: 'warn',
        category: 'ws',
        lines: 5,
        machines: ['desk (now 0.4.76)', 'laptop (now 0.4.76)'],
        first: '2026-12-26T01:00:00.000Z',
        latest: '2026-12-28T01:00:00.000Z',
        example: 'disconnected; reconnect attempt 2 in 2000ms',
      },
    ])
  })
})

describe('logReport', () => {
  const search = logSearchOf([], NOW)

  it('says when the machines logged nothing', () => {
    expect(logReport(search, [])).toEqual(['No warn or error since 2026-12-25T08:00:00.000Z.'])
    expect(logReport({ ...search, text: 'song' }, [])).toEqual([
      'No warn or error with "song" since 2026-12-25T08:00:00.000Z.',
    ])
  })

  it('names how often, what, where and when', () => {
    const report = logReport(search, [
      lines({ lines: 2 }),
      lines({ machineName: null, agentVersion: null, example: 'two\nlines' }),
    ]).join('\n')
    expect(report).toContain('2 times, warn ws: disconnected; reconnect attempt 1 in 1000ms')
    expect(report).toContain(
      'desk (now 0.4.76), 2026-12-27T09:50:20.000Z to 2026-12-27T09:50:57.000Z',
    )
    expect(report).toContain('once, warn ws: two lines')
    expect(report).toContain('a removed machine')
  })
})
