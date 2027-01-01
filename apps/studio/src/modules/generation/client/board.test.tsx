// Rules: information-architecture.md (Jobs), generation-queue.md (The board).
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { BoardRun, JobsBoardView } from '../../../shared/types/jobsBoard'
import type { WorkerView } from '../../../shared/types/worker'
import { busyWords, columnsOf, waitingWords } from './board'
import { BoardSummary, JobsBoard } from './JobsBoard'

const NOW = Date.parse('2027-01-02T12:00:00Z')
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()

/** A run of `w1` that began and ended so many minutes ago. */
const run = (id: string, began: number | null, ended: number | null, more = {}): BoardRun => ({
  id,
  isPrivate: false,
  gameId: 'adhoc',
  kind: 'image',
  model: 'z-image-turbo',
  prompt: id,
  lent: null,
  machineId: 'w1',
  state: ended === null ? 'running' : 'done',
  startedAt: began === null ? null : ago(began),
  endedAt: ended === null ? null : ago(ended),
  progress: null,
  lastError: null,
  ...more,
})

const machine = (id: string, machineName: string, more: Partial<WorkerView> = {}): WorkerView => ({
  id,
  machineName,
  username: 'webber',
  agentVersion: '0.4.95',
  engine: 'torch',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: true,
  supportedModels: [],
  status: 'online',
  lastHeartbeatAt: ago(0),
  registeredAt: ago(9999),
  currentJobId: null,
  freshnessSeconds: 3,
  ...more,
})

const desk = machine('w1', 'Desk')
const columns = (runs: ReadonlyArray<BoardRun>, machines = [desk]) =>
  columnsOf({ now: ago(0), runs }, machines)

const places = (runs: ReadonlyArray<BoardRun>) =>
  Object.fromEntries(
    (columns(runs)[0]?.blocks ?? []).map(({ run: { id }, top, height, lane, lanes }) => [
      id,
      [Math.round(top * 60), Math.round(height * 60), `${lane + 1} of ${lanes}`],
    ]),
  )

describe('a run in its column', () => {
  it('is as tall as it took, and as far down as it is ago', () => {
    expect(places([run('now', 6, null), run('before', 30, 10)])).toEqual({
      now: [0, 6, '1 of 1'],
      before: [10, 20, '1 of 1'],
    })
  })

  it('is cut off where the hour ends', () => {
    expect(places([run('long', 300, null)])).toEqual({ long: [0, 60, '1 of 1'] })
    expect(places([run('reaches in', 90, 50)])).toEqual({ 'reaches in': [50, 10, '1 of 1'] })
  })

  it('stands beside the ones that ran meanwhile, and alone again after', () => {
    expect(
      places([run('a', 10, null), run('b', 20, 5), run('c', 25, 12), run('d', 50, 40)]),
    ).toEqual({
      a: [0, 10, '1 of 2'],
      b: [5, 15, '2 of 2'],
      c: [12, 13, '1 of 2'],
      d: [40, 10, '1 of 1'],
    })
  })

  it('has no height when only its failure is known', () => {
    expect(places([run('broke', null, 4, { state: 'failed' })])).toEqual({
      broke: [4, 0, '1 of 1'],
    })
  })

  it('is never above now, whatever its times say', () => {
    expect(places([run('ahead', -2, -5)])).toEqual({ ahead: [0, 0, '1 of 1'] })
  })
})

describe('a column', () => {
  it('says how much of the hour its machine was busy, however many runs at once', () => {
    expect(columns([run('a', 30, 0), run('b', 30, 0), run('c', 90, 45)])[0]?.busy).toBe(75)
    expect(columns([])[0]?.busy).toBe(0)
  })

  it('stands by name, for each machine that is there or ran something', () => {
    const machines = [
      machine('w3', 'Laptop', { status: 'offline' }),
      machine('w4', 'Gone long ago', { status: 'offline' }),
      desk,
      machine('w2', 'Attic'),
    ]
    const runs = [run('a', 9, 8, { machineId: 'w3' }), run('b', 9, 8, { machineId: 'w9' })]

    expect(columns(runs, machines).map(({ name }) => name)).toEqual([
      'Attic',
      'Desk',
      'Laptop',
      'Removed machine',
    ])
  })

  it.each([
    ['Ready', {}],
    ['Running', { currentJobId: 'j' }],
    ['Paused', { paused: true }],
    ['Not sharing', { status: 'disabled' }],
  ] as const)('says %s of a machine without a run', (words, more) => {
    expect(columns([], [machine('w1', 'Desk', more)])[0]?.rest).toBe(words)
  })
})

describe('the summary', () => {
  const two = [desk, machine('w2', 'Attic')]

  it.each([
    ['No machine is connected', [], []],
    ['The machine is free', [], [desk]],
    ['The machine is busy', [run('a', 1, null)], [desk]],
    ['0 of 2 machines are busy', [], two],
    ['1 of 2 machines is busy', [run('a', 1, null)], two],
    ['2 of 2 machines are busy', [run('a', 1, null), run('b', 1, null, { machineId: 'w2' })], two],
  ])('says %s', (words, runs, machines) => {
    expect(busyWords(columns(runs, machines))).toBe(words)
  })

  it('says how many wait', () => {
    expect([0, 1, 1200].map(waitingWords)).toEqual([
      'nothing waits',
      '1 run waits',
      '1,200 runs wait',
    ])
  })
})

describe('the board', () => {
  const show = (board: Partial<JobsBoardView>, machines = [desk, machine('w2', 'Attic')]) => {
    const shown = { board: { now: ago(0), runs: [], next: [], waiting: 0, ...board }, machines }
    return render(
      <>
        <BoardSummary {...shown} />
        <JobsBoard {...shown} />
      </>,
    )
  }
  const column = (name: string) => within(screen.getByRole('region', { name }))

  it('names what each machine runs, and lists what it ran', () => {
    show({
      runs: [
        run('Kites over dunes', 2, null, {
          progress: { stage: 'refine', step: 2, steps: 3, at: ago(1) },
        }),
        run('A misty harbour', 5, 3),
      ],
    })

    expect(column('Desk').getAllByText('Kites over dunes')).toHaveLength(2)
    expect(column('Desk').getByText(/^Refine, 2 of 3 · 2 min/u)).toBeDefined()
    expect(column('Desk').getByText(/^2 min · Ad hoc · z-image-turbo/u)).toBeDefined()
    expect(column('Desk').getAllByRole('listitem')).toHaveLength(2)
    expect(column('Attic').getByText('Ready')).toBeDefined()
  })

  it('counts the runs of a machine that does several at once', () => {
    show({ runs: [run('a', 2, null), run('b', 3, null)] })

    expect(column('Desk').getByText('2 runs')).toBeDefined()
  })

  it('tells a lent run, and nothing of its words to who may not read them', () => {
    const lent = { kind: 'tests', lent: { to: 'Attic', exitCode: 1 } }
    show({
      runs: [
        run('vitest run', 4, 1, { ...lent, model: 'repo' }),
        run('private-1', 9, 6, {
          ...lent,
          lent: { to: 'Attic', exitCode: null },
          isPrivate: true,
          prompt: null,
          model: null,
        }),
      ],
    })

    expect(
      column('Desk').getByText('3 min · Lent to Attic · repo · Ended with exit code 1'),
    ).toBeDefined()
    expect(column('Desk').getByText('Lent run')).toBeDefined()
  })

  it('says why a run failed', () => {
    show({ runs: [run('a', null, 3, { state: 'failed', lastError: 'no uv' })] })

    expect(column('Desk').getByText(/no uv$/u)).toBeDefined()
    expect(column('Desk').getByText('Failed')).toBeDefined()
  })

  it('names what comes next, in its order', () => {
    show({ next: [run('first', 0, 0), run('second', 0, 0)], waiting: 12 })

    const next = within(screen.getByRole('list', { name: 'Next' })).getAllByRole('listitem')
    expect(next.map((line) => line.textContent)).toEqual(['first', 'second'])
    expect(screen.getByText(/12 runs wait/u)).toBeDefined()
  })

  it('says so when nothing waits, and when no machine is there', () => {
    show({}, [])

    expect(screen.getByText(/^Nothing waits/u)).toBeDefined()
    expect(screen.getByText('No machine is connected')).toBeDefined()
  })
})
