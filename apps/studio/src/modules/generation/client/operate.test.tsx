// Rules: information-architecture.md (Jobs, Machines, Models; States).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { GlobalJobView, PendingWorkerView, WorkerView } from '../../../shared/types/worker'
import { Jobs, runStateOf, runTitleOf } from './Jobs'
import { Machines, machinesSentence, takesWork } from './Machines'
import { candidatesFor, Models, routeWords } from './Models'

const now = new Date('2026-12-12T12:00:00Z')
const ok = { ok: true as const, value: null }

const job = (overrides: Partial<GlobalJobView>): GlobalJobView => ({
  id: 'job-1',
  gameId: 'adhoc',
  kind: 'image',
  model: 'z-image-turbo',
  vramGbEstimate: 8,
  status: 'done',
  attempts: 1,
  claimedBy: 'w1',
  claimedAt: null,
  startedAt: null,
  completedAt: null,
  updatedAt: '2026-12-12T11:56:00Z',
  lastError: null,
  prompt: 'A misty harbour',
  progress: null,
  resultPath: null,
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  ...overrides,
})

const machine = (overrides: Partial<WorkerView>): WorkerView => ({
  id: 'w1',
  machineName: 'PCWebber',
  username: 'webber',
  agentVersion: '0.4.46',
  engine: 'torch',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: true,
  supportedModels: ['z-image-turbo', 'lama'],
  status: 'online',
  lastHeartbeatAt: '2026-12-12T11:59:00Z',
  registeredAt: '2026-11-01T00:00:00Z',
  currentJobId: null,
  freshnessSeconds: 3,
  ...overrides,
})

describe('Jobs', () => {
  it('reads every queue status as a run state', () => {
    expect(runStateOf('claimed')).toBe('running')
    expect(runStateOf('pending')).toBe('waiting')
    expect(runStateOf('queued')).toBe('waiting')
    expect(runStateOf('done')).toBe('done')
    expect(runStateOf('failed')).toBe('failed')
  })

  it('names a run by its prompt, else its kind', () => {
    expect(runTitleOf({ prompt: '  ', kind: 'sound' })).toBe('Sound')
    expect(runTitleOf({ prompt: 'A fox', kind: 'image' })).toBe('A fox')
  })

  it('names a failed run’s reason and runs it again', async () => {
    const api = { retry: vi.fn(async () => ok), cancel: vi.fn(async () => ok) }
    const onChanged = vi.fn(async () => undefined)
    render(
      <Jobs
        jobs={[job({ status: 'failed', lastError: 'Out of memory' })]}
        machines={[machine({})]}
        api={api}
        onChanged={onChanged}
        now={now}
        showResolved={false}
        onShowResolved={vi.fn()}
      />,
    )
    expect(screen.getByText('Out of memory')).toBeDefined()
    expect(screen.getByText(/Ad hoc · z-image-turbo · on PCWebber · 4 min ago/)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(api.retry).toHaveBeenCalledWith('job-1')
    expect(onChanged).toHaveBeenCalled()
  })

  it('filters by state and teaches when nothing matches', async () => {
    render(
      <Jobs
        jobs={[
          job({ id: 'a', status: 'done' }),
          job({ id: 'b', status: 'queued', prompt: 'Waits' }),
        ]}
        machines={[]}
        api={{ retry: vi.fn(), cancel: vi.fn(async () => ok) }}
        onChanged={vi.fn(async () => undefined)}
        now={now}
        showResolved={false}
        onShowResolved={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByRole('radio', { name: /Waiting/ }))
    const rows = within(screen.getByRole('list', { name: 'Runs' })).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(within(rows[0]!).getByRole('button', { name: 'Cancel' })).toBeDefined()
    await userEvent.click(screen.getByRole('radio', { name: /Failed/ }))
    expect(screen.getByText(/No runs match/)).toBeDefined()
  })

  it('hides resolved failures behind a switch', async () => {
    const onShowResolved = vi.fn()
    render(
      <Jobs
        jobs={[]}
        machines={[]}
        api={{ retry: vi.fn(), cancel: vi.fn() }}
        onChanged={vi.fn()}
        showResolved={false}
        onShowResolved={onShowResolved}
      />,
    )
    const toggle = screen.getByRole('switch', { name: 'Show resolved failures' })
    expect(toggle).toHaveProperty('checked', false)
    await userEvent.click(toggle)
    expect(onShowResolved).toHaveBeenCalledWith(true)
  })

  it('says who resolved a shown failure, when and why', () => {
    render(
      <Jobs
        jobs={[
          job({
            status: 'failed',
            lastError: 'no SVG in the output',
            resolvedAt: '2026-12-12T10:00:00Z',
            resolvedBy: 'Webber',
            resolution: 'Fixed: sampled again',
          }),
        ]}
        machines={[]}
        api={{ retry: vi.fn(), cancel: vi.fn() }}
        onChanged={vi.fn()}
        now={now}
        showResolved
        onShowResolved={vi.fn()}
      />,
    )
    expect(screen.getByRole('switch', { name: 'Show resolved failures' })).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByText('Resolved by Webber 2 h ago: Fixed: sampled again')).toBeDefined()
  })

  // generation-queue.md, "A job's stage".
  it('says the stage a running job is in', () => {
    render(
      <Jobs
        jobs={[
          job({
            status: 'claimed',
            kind: 'mesh',
            model: 'trellis2-ultrashape',
            progress: { stage: 'refine', step: 2, steps: 3, at: '2026-12-12T11:55:00Z' },
          }),
        ]}
        machines={[]}
        api={{ retry: vi.fn(), cancel: vi.fn() }}
        onChanged={vi.fn()}
        now={now}
        showResolved={false}
        onShowResolved={vi.fn()}
      />,
    )

    expect(screen.getByText(/Refine, 2 of 3/u)).toBeDefined()
  })

  it('teaches the next step when there are no runs', () => {
    render(
      <Jobs
        jobs={[]}
        machines={[]}
        api={{ retry: vi.fn(), cancel: vi.fn() }}
        onChanged={vi.fn()}
        showResolved={false}
        onShowResolved={vi.fn()}
      />,
    )
    expect(screen.getByText(/No runs yet/)).toBeDefined()
  })
})

describe('Machines', () => {
  it('opens on one sentence of how many machines take work', () => {
    expect(machinesSentence([])).toMatch(/^No machines yet/)
    expect(machinesSentence([machine({})])).toBe('The one machine is taking work.')
    expect(
      machinesSentence([
        machine({}),
        machine({ status: 'offline' }),
        machine({ paused: true }),
        machine({ status: 'idle' }),
      ]),
    ).toBe('Two of four machines are taking work.')
    expect(takesWork(machine({ status: 'disabled' }))).toBe(false)
  })

  it('lets the owner let a machine join', async () => {
    const join: PendingWorkerView = {
      id: 'p1',
      installId: 'i1',
      machineName: 'UT180461',
      username: 'ana',
      label: null,
      agentVersion: '0.4.46',
      engine: 'torch',
      vramTotalGb: 12,
      vramThresholdGb: 10,
      supportedModels: [],
      sourceIp: '1.2.3.4',
      userAgent: 'studio-worker',
      status: 'pending',
      requestedAt: '2026-12-12T11:00:00Z',
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
      machineId: null,
      sameMachineAs: [],
    }
    const api = {
      approveJoin: vi.fn(async () => ok),
      rejectJoin: vi.fn(async () => ok),
      setPaused: vi.fn(async () => ok),
    }
    render(
      <Machines
        owner
        machines={[machine({})]}
        joins={[join]}
        api={api}
        onChanged={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Let it join' }))
    expect(api.approveJoin).toHaveBeenCalledWith('p1')
  })

  it('shows members the machines without controls', () => {
    render(
      <Machines
        owner={false}
        machines={[machine({ currentJobId: 'job-1' })]}
        joins={[]}
        api={{ approveJoin: vi.fn(), rejectJoin: vi.fn(), setPaused: vi.fn() }}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText('Running a job now.')).toBeDefined()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('Models', () => {
  it('says where a model runs and what a run costs', () => {
    expect(routeWords('z-image-turbo', 'generate', now.toISOString())).toBe(
      'On the team’s machines · free',
    )
    expect(routeWords('nobody', 'generate', now.toISOString())).toBe('Not set up to run')
  })

  it('offers only models that run in the role, the default first', () => {
    const candidates = candidatesFor('remove', 'lama')
    expect(candidates[0]).toBe('lama')
    expect(candidates).not.toContain('z-image-turbo')
  })

  it('offers Ideogram 4.6 dev for both Change and Remove', () => {
    expect(candidatesFor('change', null)).toContain('ideogram-4.6-dev')
    expect(candidatesFor('remove', null)).toContain('ideogram-4.6-dev')
  })

  it('lets the owner make another model the default', async () => {
    const setDefault = vi.fn(async () => ok)
    render(
      <Models
        owner
        defaults={{ generate: 'z-image-turbo', change: null, remove: 'lama' }}
        setDefault={setDefault}
        onChanged={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    expect(screen.getByText('No default yet')).toBeDefined()
    const generate = screen.getByRole('region', { name: 'Make a picture' })
    await userEvent.click(within(generate).getByText(/other models?/))
    await userEvent.click(within(generate).getAllByRole('button', { name: 'Make default' })[0]!)
    expect(setDefault).toHaveBeenCalledWith('generate', expect.any(String))
  })
})
