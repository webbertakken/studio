// Rules: information-architecture.md (Jobs; States), generation-queue.md ("Reading the queue", "Resolved failures").
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { JobsBoardView } from '../../../shared/types/jobsBoard'
import type { GlobalJobView, JobCount, WorkerView } from '../../../shared/types/worker'
import { Jobs } from './Jobs'
import {
  countOf,
  jobsQuery,
  jobsSearch,
  type JobsSearch,
  machineOf,
  nextTryWords,
  runStateOf,
  tookWords,
  viewOf,
} from './jobsView'
import { runTitleOf } from './jobTitle'
import type { ReadOlderJobs } from './useOlderJobs'

const now = new Date('2026-12-12T12:00:00Z')
const ok = { ok: true as const, value: null }

const job = (overrides: Partial<GlobalJobView>): GlobalJobView => ({
  id: 'job-1',
  isPrivate: false,
  gameId: 'adhoc',
  kind: 'image',
  model: 'z-image-turbo',
  vramGbEstimate: 8,
  status: 'done',
  attempts: 0,
  retryAt: null,
  claimedBy: 'w1',
  lastWorkerId: 'w1',
  claimedAt: null,
  startedAt: '2026-12-12T11:53:06Z',
  completedAt: '2026-12-12T11:56:00Z',
  updatedAt: '2026-12-12T11:56:00Z',
  lastError: null,
  prompt: 'A misty harbour',
  progress: null,
  resultPath: null,
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  lent: null,
  ...overrides,
})

const failed = (overrides: Partial<GlobalJobView> = {}): GlobalJobView =>
  job({
    status: 'failed',
    attempts: 3,
    claimedBy: null,
    startedAt: null,
    completedAt: null,
    lastError: 'Out of memory',
    ...overrides,
  })

const machine = (overrides: Partial<WorkerView> = {}): WorkerView => ({
  id: 'w1',
  machineName: 'PCWebber',
  username: 'webber',
  agentVersion: '0.4.46',
  engine: 'torch',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: true,
  supportedModels: [],
  status: 'online',
  lastHeartbeatAt: '2026-12-12T11:59:00Z',
  registeredAt: '2026-11-01T00:00:00Z',
  currentJobId: null,
  freshnessSeconds: 3,
  ...overrides,
})

const count = (overrides: Partial<JobCount>): JobCount => ({
  gameId: 'adhoc',
  status: 'done',
  lastWorkerId: 'w1',
  jobs: 1,
  ...overrides,
})

/** A queue far longer than a page. */
const longQueue = [
  count({ jobs: 9_677 }),
  count({ jobs: 9_836, lastWorkerId: 'w2' }),
  count({ jobs: 495, lastWorkerId: 'w2', gameId: 'poker' }),
  count({ jobs: 6, status: 'failed', lastWorkerId: 'w2', gameId: 'poker' }),
  count({ jobs: 1, status: 'queued', lastWorkerId: null }),
]

const renderJobs = ({
  jobs = [],
  counts = [],
  machines = [machine()],
  board = null,
  search = { view: 'list' },
  readOlder = async () => ({ ok: true, value: { jobs: [] } }),
}: {
  jobs?: ReadonlyArray<GlobalJobView>
  counts?: ReadonlyArray<JobCount>
  machines?: ReadonlyArray<WorkerView>
  board?: JobsBoardView | null
  search?: JobsSearch
  readOlder?: ReadOlderJobs
}) => {
  const api = { retry: vi.fn(async () => ok), cancel: vi.fn(async () => ok) }
  const onChanged = vi.fn(async () => undefined)
  const onSearch = vi.fn(async (_search: JobsSearch) => undefined)
  render(
    <Jobs
      board={board}
      jobs={jobs}
      counts={counts}
      machines={machines}
      readOlder={readOlder}
      api={api}
      onChanged={onChanged}
      now={now}
      search={search}
      onSearch={onSearch}
    />,
  )
  return { api, onChanged, onSearch }
}

describe('a job in words', () => {
  it('reads every queue status as a run state', () => {
    expect(runStateOf('claimed')).toBe('running')
    expect(runStateOf('pending')).toBe('waiting')
    expect(runStateOf('queued')).toBe('waiting')
    expect(runStateOf('done')).toBe('done')
    expect(runStateOf('failed')).toBe('failed')
  })

  it('is called by its prompt, else its kind', () => {
    expect(runTitleOf(job({ prompt: '  ', kind: 'sound' }))).toBe('Sound')
    expect(runTitleOf(job({ prompt: 'A fox' }))).toBe('A fox')
  })

  it('says how long it took, or has run so far', () => {
    expect(tookWords(job({}), now)).toBe('2 min 54 s')
    expect(tookWords(job({ status: 'claimed', startedAt: '2026-12-12T11:59:20Z' }), now)).toBe(
      '40 s',
    )
    expect(tookWords(job({ startedAt: '2026-12-12T10:50:00Z' }), now)).toBe('1 h 6 min')
    expect(tookWords(job({ startedAt: '2026-12-12T11:55:00Z' }), now)).toBe('1 min')
    expect(tookWords(failed(), now)).toBeUndefined()
    expect(tookWords(job({ completedAt: null }), now)).toBeUndefined()
  })
})

describe('a run that a machine lends to another', () => {
  const lent = (overrides: Partial<GlobalJobView> = {}): GlobalJobView =>
    job({
      id: 'lent-1',
      gameId: '_lent',
      kind: 'tests',
      model: 'minigames',
      prompt: 'vitest run src/room',
      status: 'claimed',
      completedAt: null,
      lent: { to: 'Desk', exitCode: null },
      ...overrides,
    })
  const itsCount = count({ gameId: '_lent', status: 'claimed' })

  it('names itself and its main', () => {
    renderJobs({ jobs: [lent()], counts: [itsCount] })

    expect(screen.getByText('vitest run src/room')).toBeTruthy()
    expect(screen.getByText(/^Lent to Desk · minigames/u)).toBeTruthy()
  })

  it('is a lent run and no more to everybody but the owner', () => {
    renderJobs({
      jobs: [lent({ isPrivate: true, model: null, prompt: null })],
      counts: [itsCount],
    })

    expect(screen.getByText('Lent run')).toBeTruthy()
  })

  it('offers nothing to press when it broke off', () => {
    const broke = lent({ status: 'failed', lastError: 'The machine went silent' })
    renderJobs({ jobs: [broke], counts: [{ ...itsCount, status: 'failed' }] })

    expect(screen.getAllByText('The machine went silent')[0]).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run again' })).toBeNull()
  })

  it('names an exit code that is not 0', () => {
    const ended = (exitCode: number) =>
      lent({ id: `e${exitCode}`, status: 'done', lent: { to: 'Desk', exitCode } })
    renderJobs({
      jobs: [ended(0), ended(3)],
      counts: [{ ...itsCount, status: 'done', jobs: 2 }],
    })

    expect(screen.getAllByText(/Ended with exit code/u)).toHaveLength(1)
    expect(screen.getByText(/Ended with exit code 3/u)).toBeTruthy()
  })
})

describe('the machine of a job', () => {
  it('is the one that holds or finished it, or the last a failed job was tried on', () => {
    expect(machineOf(job({}))).toBe('w1')
    expect(machineOf(failed({ lastWorkerId: 'w2' }))).toBe('w2')
  })

  it('is none for a job that waits, or was cancelled before it ran', () => {
    expect(machineOf(job({ status: 'queued', claimedBy: null }))).toBeNull()
    expect(machineOf(failed({ attempts: 0 }))).toBeNull()
  })
})

describe('the address of Jobs', () => {
  it('asks for the jobs of a state and a project, from where the page ends', () => {
    expect(jobsQuery({})).toBe('?lent=include&limit=100')
    expect(jobsQuery({ state: 'waiting', project: 'poker', resolved: true }, 200)).toBe(
      '?lent=include&limit=100&offset=200&status=pending%2Cqueued&project=poker&resolved=include',
    )
  })

  it('refuses a state that is none, and passes over the page an older link names', () => {
    expect(jobsSearch.safeParse({ state: 'lost' }).success).toBe(false)
    expect(jobsSearch.parse({ state: 'done', view: 'machines', page: 2 })).toEqual({
      state: 'done',
      view: 'machines',
    })
  })
})

describe('Jobs', () => {
  it('counts the whole queue, not the page it shows', () => {
    renderJobs({ jobs: [job({})], counts: longQueue })

    expect(screen.getByRole('radio', { name: 'All 20,015' })).toBeDefined()
    expect(screen.getByRole('radio', { name: 'Done 20,008' })).toBeDefined()
    expect(screen.getByRole('radio', { name: 'Waiting 1' })).toBeDefined()
  })

  it('counts the states of the project it is filtered by', () => {
    expect(countOf(longQueue, { project: 'poker' })).toBe(501)
    renderJobs({ jobs: [failed()], counts: longQueue, search: { project: 'poker' } })

    expect(screen.getByRole('radio', { name: 'All 501' })).toBeDefined()
    expect(screen.getByRole('radio', { name: 'Failed 6' })).toBeDefined()
  })

  it('keeps the view as another state or project is asked', async () => {
    const { onSearch } = renderJobs({
      jobs: [job({})],
      counts: longQueue,
      search: { view: 'list' },
    })

    await userEvent.click(screen.getByRole('radio', { name: /Failed/u }))
    expect(onSearch).toHaveBeenLastCalledWith({ view: 'list', state: 'failed' })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Project' }), 'poker')
    expect(onSearch).toHaveBeenLastCalledWith({ view: 'list', project: 'poker' })
  })

  it('opens by machine, and a link with a filter opens the list', () => {
    expect(viewOf({})).toBe('machines')
    expect(viewOf({ state: 'failed' })).toBe('list')
    expect(viewOf({ project: 'poker' })).toBe('list')
    expect(viewOf({ resolved: true })).toBe('list')
    expect(viewOf({ state: 'failed', view: 'machines' })).toBe('machines')
    expect(jobsSearch.parse({ view: 'machines' })).toEqual({ view: 'machines' })
  })

  it('leaves the filters behind as it goes to the machines', async () => {
    const { onSearch } = renderJobs({
      jobs: [failed()],
      counts: longQueue,
      search: { view: 'list', state: 'failed' },
    })

    await userEvent.click(screen.getByRole('radio', { name: 'By machine' }))

    expect(onSearch).toHaveBeenLastCalledWith({})
  })

  it('shows a pressed choice at once, while its jobs are still being read', async () => {
    const { onSearch } = renderJobs({ jobs: [job({})], counts: longQueue })
    const reading = Promise.withResolvers<undefined>()
    onSearch.mockReturnValueOnce(reading.promise)

    await userEvent.click(screen.getByRole('radio', { name: 'By machine' }))

    expect(screen.getByRole('radio', { name: 'By machine' })).toHaveProperty('checked', true)
    expect(screen.getByRole('list', { name: 'Runs' })).toBeDefined()
    reading.resolve(undefined)
  })

  it('grows by older jobs, and says when they could not be read', async () => {
    const newest = Array.from({ length: 100 }, (_, index) => job({ id: `job-${index}` }))
    const readOlder = vi
      .fn<ReadOlderJobs>()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        error: { error: 'Try again shortly', code: 'unavailable' },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: { jobs: [job({ id: 'old', prompt: 'The oldest', updatedAt: '2026-12-01' })] },
      })
    renderJobs({ jobs: newest, counts: longQueue, readOlder })

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByText('The next page could not be read.')).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))

    expect(readOlder).toHaveBeenLastCalledWith(100)
    expect(screen.getAllByRole('listitem')).toHaveLength(101)
    expect(screen.getByText('The oldest')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('names a failed run’s reason and machine, and runs it again', async () => {
    const { api, onChanged } = renderJobs({ jobs: [failed()], counts: longQueue })

    expect(screen.getByText('Out of memory')).toBeDefined()
    expect(screen.getByText(/Ad hoc · z-image-turbo · on PCWebber · 4 min ago/u)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(api.retry).toHaveBeenCalledWith('job-1')
    expect(onChanged).toHaveBeenCalled()
  })

  it('says when a run that ran out of attempts is tried again, why, and where it failed', async () => {
    const waiting = failed({ status: 'queued', retryAt: '2026-12-12T12:08:00Z' })
    const { api } = renderJobs({ jobs: [waiting], counts: longQueue })

    expect(screen.getByText('Tries again in 8 min')).toBeDefined()
    expect(screen.getByText('Out of memory')).toBeDefined()
    expect(screen.getByText(/on PCWebber/u)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Try now' }))
    expect(api.retry).toHaveBeenCalledWith('job-1')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined()
  })

  it('says a later try in hours, and one that is due', () => {
    const at = (retryAt: string) => nextTryWords({ status: 'queued', retryAt }, now)
    expect(at('2026-12-12T18:00:00Z')).toBe('Tries again in 6 h')
    expect(at('2026-12-12T11:59:00Z')).toBe('Tries again as soon as a machine is free')
    expect(nextTryWords({ status: 'claimed', retryAt: null }, now)).toBeUndefined()
  })

  it('offers a waiting run Cancel', () => {
    renderJobs({ jobs: [job({ status: 'queued', claimedBy: null })], counts: longQueue })
    const rows = within(screen.getByRole('list', { name: 'Runs' })).getAllByRole('listitem')
    expect(within(rows[0]!).getByRole('button', { name: 'Cancel' })).toBeDefined()
  })

  it('shows another member’s private run as one a machine is busy with, and nothing to do with it', () => {
    const privateRun = { isPrivate: true, prompt: null }
    renderJobs({
      jobs: [
        job({ id: 'private-1', ...privateRun, status: 'claimed' }),
        job({ id: 'private-2', ...privateRun, status: 'queued' }),
      ],
      counts: longQueue,
    })
    expect(screen.getAllByText('Private run')).toHaveLength(2)
    expect(screen.getAllByText(/on PCWebber/u)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(screen.queryByText('private-1')).toBeNull()
  })

  it('shows resolved failures among the failed ones when asked', async () => {
    const { onSearch } = renderJobs({ counts: longQueue })
    const toggle = screen.getByRole('switch', { name: 'Show resolved failures' })
    expect(toggle).toHaveProperty('checked', false)
    await userEvent.click(toggle)
    expect(onSearch).toHaveBeenLastCalledWith({ view: 'list', resolved: true, state: 'failed' })
  })

  it('says who resolved a shown failure, when and why', () => {
    renderJobs({
      jobs: [
        failed({
          resolvedAt: '2026-12-12T10:00:00Z',
          resolvedBy: 'Webber',
          resolution: 'Fixed: sampled again',
        }),
      ],
      counts: longQueue,
      search: { view: 'list', resolved: true, state: 'failed' },
    })
    expect(screen.getByRole('switch', { name: 'Show resolved failures' })).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByText('Resolved by Webber 2 h ago: Fixed: sampled again')).toBeDefined()
  })

  // generation-queue.md, "A job's stage".
  it('says the stage a running job is in', () => {
    renderJobs({
      jobs: [
        job({
          status: 'claimed',
          kind: 'mesh',
          progress: { stage: 'refine', step: 2, steps: 3, at: '2026-12-12T11:55:00Z' },
        }),
      ],
      counts: longQueue,
    })
    expect(screen.getByText(/Refine, 2 of 3/u)).toBeDefined()
  })

  it('teaches the next step when nothing matches, and when there are no runs', () => {
    renderJobs({ counts: longQueue, search: { state: 'running' } })
    expect(screen.getByText(/No runs match/u)).toBeDefined()
    renderJobs({})
    expect(screen.getByText(/No runs yet/u)).toBeDefined()
  })
})
