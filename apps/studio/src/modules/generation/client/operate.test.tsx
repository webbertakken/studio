// Rules: information-architecture.md (Machines, Models; States).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { WorkerView } from '../../../shared/types/worker'
import { renderInRouter } from '../../../test/renderInRouter'
import type { GenerationApi } from './generationApi'
import { Machines, machinesSentence, takesWork } from './Machines'
import { candidatesFor, Models, routeWords } from './Models'

const now = new Date('2026-12-12T12:00:00Z')
const ok = { ok: true as const, value: null }
const people = [
  { id: 'u-webber', name: 'Webber', email: 'webber@studio.test' },
  { id: 'u-ana', name: 'Ana', email: 'ana@studio.test' },
]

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
    expect(machinesSentence([machine({ paused: true }), machine({ status: 'offline' })])).toBe(
      'None of two machines is taking work.',
    )
    expect(takesWork(machine({ status: 'disabled' }))).toBe(false)
  })

  it('shows members the machines without controls', () => {
    render(
      <Machines
        owner={false}
        machines={[machine({ currentJobId: 'job-1' }), machine({ id: 'w2', status: 'offline' })]}
        joins={[]}
        people={people}
        api={{
          approveJoin: vi.fn(),
          rejectJoin: vi.fn(),
          setPaused: vi.fn(),
          setOwner: vi.fn(),
          setMayLendTo: vi.fn(),
          remove: vi.fn(),
        }}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText('Running a job now.')).toBeDefined()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

// worker-pool.md, `DELETE /workers/:id`; information-architecture.md, Machines.
describe('removing a machine', () => {
  const gone = machine({ id: 'w9', machineName: 'bb-c9', status: 'offline' })

  const renderMachines = (
    machines: ReadonlyArray<WorkerView>,
    remove: GenerationApi['remove'] = vi.fn(async () => ok),
  ) => {
    const onChanged = vi.fn(async () => undefined)
    render(
      <Machines
        owner
        machines={machines}
        joins={[]}
        people={people}
        api={{
          approveJoin: vi.fn(),
          rejectJoin: vi.fn(),
          setPaused: vi.fn(),
          setOwner: vi.fn(),
          setMayLendTo: vi.fn(),
          remove,
        }}
        onChanged={onChanged}
        now={now}
      />,
    )
    return { remove, onChanged }
  }

  it.each([
    ['takes work', machine({})],
    ['is between jobs', machine({ status: 'idle' })],
    ['has sharing switched off', machine({ status: 'disabled' })],
    ['went offline with a job in its hands', machine({ status: 'offline', currentJobId: 'job-1' })],
  ])('is not offered on a machine that %s', (_, present) => {
    renderMachines([present])
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })

  it('is offered on an offline machine, a paused one too', () => {
    renderMachines([gone, machine({ id: 'w2', status: 'offline', paused: true })])
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2)
  })

  it('asks once, says what happens, and changes nothing when the machine is kept', async () => {
    const { remove, onChanged } = renderMachines([gone])

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const question = screen.getByRole('group', { name: 'Remove bb-c9' })
    expect(question.textContent).toContain(
      'Remove bb-c9? It leaves the studio. If it comes back, it asks to join again.',
    )
    expect(document.activeElement).toBe(within(question).getByRole('button', { name: 'Keep' }))
    expect(remove).not.toHaveBeenCalled()

    await userEvent.keyboard('{Enter}')
    expect(screen.queryByRole('group', { name: 'Remove bb-c9' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove' }))
    expect(remove).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('removes that machine once the owner says so, and reads the machines again', async () => {
    const { remove, onChanged } = renderMachines([machine({}), gone])

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const question = screen.getByRole('group', { name: 'Remove bb-c9' })
    await userEvent.click(within(question).getByRole('button', { name: 'Remove' }))

    expect(remove).toHaveBeenCalledExactlyOnceWith('w9')
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it('says why when the studio refuses', async () => {
    const { onChanged } = renderMachines(
      [gone],
      vi.fn(async () => ({
        ok: false as const,
        status: 403,
        error: { error: 'Only the owner may do this', code: 'refused' as const },
      })),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const question = screen.getByRole('group', { name: 'Remove bb-c9' })
    await userEvent.click(within(question).getByRole('button', { name: 'Remove' }))

    expect(screen.getByRole('alert').textContent).toBe('Only the owner may do this')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('takes the question back when the machine returns while it is asked', async () => {
    const props = {
      owner: true,
      joins: [],
      people,
      api: {
        approveJoin: vi.fn(),
        rejectJoin: vi.fn(),
        setPaused: vi.fn(),
        setOwner: vi.fn(),
        setMayLendTo: vi.fn(),
        remove: vi.fn(),
      },
      onChanged: vi.fn(async () => undefined),
      now,
    }
    const { rerender } = render(<Machines {...props} machines={[gone]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))

    rerender(<Machines {...props} machines={[{ ...gone, status: 'online' }]} />)

    expect(screen.queryByRole('group', { name: 'Remove bb-c9' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDefined()

    rerender(<Machines {...props} machines={[gone]} />)

    expect(screen.queryByRole('group', { name: 'Remove bb-c9' })).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })
})

// worker-pool.md, Shared machines; information-architecture.md, Machines.
describe('whose a machine is', () => {
  const renderCard = (ownerUid: string | undefined, setOwner: GenerationApi['setOwner']) => {
    const props = {
      owner: true,
      joins: [],
      people,
      api: {
        approveJoin: vi.fn(),
        rejectJoin: vi.fn(),
        setPaused: vi.fn(),
        setOwner,
        setMayLendTo: vi.fn(),
        remove: vi.fn(),
      },
      onChanged: vi.fn(async () => undefined),
      now,
    }
    const cardOf = (uid: string | undefined) => (
      <Machines {...props} machines={[machine(uid === undefined ? {} : { ownerUid: uid })]} />
    )
    const { rerender } = render(cardOf(ownerUid))
    const field = screen.getByRole<HTMLSelectElement>('combobox', { name: 'PCWebber belongs to' })
    return {
      field,
      shown: () => field.selectedOptions[0]?.textContent,
      onChanged: props.onChanged,
      now: (uid?: string) => rerender(cardOf(uid)),
    }
  }

  it('is nobody’s until the owner says so, and may be given back', async () => {
    const setOwner = vi.fn(async () => ok)
    const card = renderCard(undefined, setOwner)
    expect(card.shown()).toBe('Nobody')

    await userEvent.selectOptions(card.field, 'Webber')
    expect(setOwner).toHaveBeenLastCalledWith('w1', 'u-webber')
    expect(card.onChanged).toHaveBeenCalledOnce()
    card.now('u-webber')
    expect(card.shown()).toBe('Webber')
    expect(document.activeElement).toBe(card.field)

    await userEvent.selectOptions(card.field, 'Nobody')
    expect(setOwner).toHaveBeenLastCalledWith('w1', null)
  })

  it('goes back to what it was when the studio refuses, and says why', async () => {
    const card = renderCard('u-ana', async () => ({
      ok: false as const,
      status: 404,
      error: { error: 'No such member', code: 'refused' as const },
    }))
    await userEvent.selectOptions(card.field, 'Webber')
    expect(screen.getByRole('alert').textContent).toBe('No such member')
    expect(card.shown()).toBe('Ana')
    expect(card.onChanged).not.toHaveBeenCalled()
  })

  it('names an owner who left the team as such', () => {
    expect(renderCard('u-gone', vi.fn()).shown()).toBe('Somebody who left')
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
    await renderInRouter(
      <Models
        owner
        judges={{ judge_sound: null, judge_music: null }}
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

// worker-pool.md, Lending.
describe('whom a machine may lend to', () => {
  it('is no machine until the owner picks another one', async () => {
    const setMayLendTo = vi.fn(async () => ok)
    const api = {
      approveJoin: vi.fn(),
      rejectJoin: vi.fn(),
      setPaused: vi.fn(),
      setOwner: vi.fn(),
      setMayLendTo,
      remove: vi.fn(),
    }
    const machines = [machine({}), machine({ id: 'w2', machineName: 'JJ-PC', mayLendTo: 'gone' })]
    const props = { machines, joins: [], people, api, onChanged: vi.fn(async () => undefined), now }
    const { rerender } = render(<Machines {...props} owner />)
    const field = (name: string) =>
      screen.getByRole<HTMLSelectElement>('combobox', {
        name: `${name} may lend to`,
      })
    const names = (name: string) => [...field(name).options].map((option) => option.textContent)
    expect(field('PCWebber').selectedOptions[0]?.textContent).toBe('No machine')
    expect(names('PCWebber')).toEqual(['No machine', 'JJ-PC'])
    expect(names('JJ-PC')).toEqual(['No machine', 'A machine that left', 'PCWebber'])

    await userEvent.selectOptions(field('JJ-PC'), 'PCWebber')
    expect(setMayLendTo).toHaveBeenLastCalledWith('w2', 'w1')
    await userEvent.selectOptions(field('JJ-PC'), 'No machine')
    expect(setMayLendTo).toHaveBeenLastCalledWith('w2', null)

    rerender(<Machines {...props} owner={false} />)
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
