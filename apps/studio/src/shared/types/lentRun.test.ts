// Rules: worker-pool.md (Lent runs).
import { describe, expect, it } from 'vitest'
import { LentRun } from './lentRun'

const told = {
  id: 'r1',
  lentTo: 'Desk',
  name: 'vitest',
  repository: 'repo',
  startedAt: '2027-01-02T12:00:00.123456Z',
}

describe('the lent runs a worker tells of', () => {
  it('reads one that runs', () => {
    expect(LentRun.parseAll([told])).toEqual([
      {
        ...told,
        startedAt: '2027-01-02T12:00:00.123Z',
        endedAt: null,
        exitCode: null,
        why: null,
      },
    ])
  })

  it('clips a long text in the place of refusing it', () => {
    expect(LentRun.parseAll([{ ...told, name: 'a'.repeat(900) }])?.[0]?.name).toHaveLength(300)
  })

  it.each([
    ['no list', told],
    ['more than it may tell', Array.from({ length: 65 }, () => told)],
    ['no run', ['r1']],
    ['no id', [{ ...told, id: '' }]],
    ['no machine it runs for', [{ ...told, lentTo: 7 }]],
    ['no name', [{ ...told, name: null }]],
    ['no start', [{ ...told, startedAt: 'yesterday' }]],
    ['an end that is no moment', [{ ...told, endedAt: 'soon' }]],
  ])('refuses %s', (_, runs) => {
    expect(LentRun.parseAll(runs)).toBeNull()
  })

  it.each([
    ['runs', { endedAt: null, exitCode: null }, 'claimed'],
    ['came to its end, whatever it found', { endedAt: told.startedAt, exitCode: 1 }, 'done'],
    ['broke off', { endedAt: told.startedAt, exitCode: null }, 'failed'],
  ] as const)('says the state of one that %s', (_, ends, state) => {
    expect(LentRun.statusOf({ ...told, why: null, ...ends })).toBe(state)
  })
})
