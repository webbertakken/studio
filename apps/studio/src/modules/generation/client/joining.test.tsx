// Rules: worker-pool.md (Joining the pool); information-architecture.md (Machines).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { PendingWorkerView } from '../../../shared/types/worker'
import { Machines } from './Machines'

const now = new Date('2026-12-12T12:00:00Z')

const asking = (over: Partial<PendingWorkerView> = {}): PendingWorkerView => ({
  id: 'p1',
  installId: 'i1',
  machineName: 'UT180461',
  username: 'ana',
  label: null,
  agentVersion: '0.4.67',
  engine: 'torch',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  supportedModels: [],
  sourceIp: '198.51.100.7',
  userAgent: 'studio-worker',
  status: 'pending',
  requestedAt: '2026-12-12T11:00:00Z',
  decidedAt: null,
  decidedBy: null,
  rejectionReason: null,
  machineId: null,
  code: 'BCDF-GHJK',
  showsCode: true,
  askedFrom: 'Utrecht, NL',
  sameNameAs: [],
  sameMachineAs: [],
  ...over,
})

/** Shows the owner one computer that asks to join, and answers the approval it may lead to. */
const show = (over: Partial<PendingWorkerView> = {}) => {
  const approveJoin = vi.fn(async () => ({ ok: true as const, value: null }))
  const { container } = render(
    <Machines
      owner
      machines={[]}
      joins={[asking(over)]}
      people={[]}
      api={{
        approveJoin,
        rejectJoin: vi.fn(),
        setPaused: vi.fn(),
        setOwner: vi.fn(),
        setMayLendTo: vi.fn(),
        remove: vi.fn(),
      }}
      onChanged={vi.fn(async () => undefined)}
      now={now}
    />,
  )
  return { approveJoin, row: container.querySelector('li')?.textContent ?? '' }
}

const letItJoin = () => userEvent.click(screen.getByRole('button', { name: 'Let it join' }))

describe('a computer that asks to join', () => {
  it('shows its code beside the wish to compare it, and joins by one press', async () => {
    const { approveJoin, row } = show()
    expect(row).toContain(
      'Let it join only if the studio worker on that computer shows this code: BCDF-GHJK',
    )
    await letItJoin()
    expect(approveJoin).toHaveBeenCalledWith('p1')
  })

  it('says where it was asked from, or that nobody knows', () => {
    expect(show().row).toContain('asked 1 h ago from Utrecht, NL')
    expect(show({ askedFrom: null }).row).toContain('from an unknown place')
  })

  it('says that a program without a code cannot be told from another, and asks once more', async () => {
    const { approveJoin, row } = show({ agentVersion: '0.4.66', showsCode: false })
    expect(row).toContain('It says it runs version 0.4.66, which cannot show a code')
    expect(row).toContain('BCDF-GHJK')
    await letItJoin()
    expect(approveJoin).not.toHaveBeenCalled()
    expect(screen.getByText(/Let it join without comparing a code\?/)).toBeDefined()
    await letItJoin()
    expect(approveJoin).toHaveBeenCalledWith('p1')
  })

  it('lets the owner think again about a program without a code', async () => {
    const { approveJoin } = show({ showsCode: false })
    await letItJoin()
    await userEvent.click(screen.getByRole('button', { name: 'Not yet' }))
    expect(screen.queryByText(/without comparing/)).toBeNull()
    expect(approveJoin).not.toHaveBeenCalled()
  })

  it('says that a name is taken, and that anybody can give it', () => {
    const { row } = show({ sameNameAs: [{ id: 'w1', machineName: 'UT180461' }] })
    expect(row).toContain(
      'UT180461 is already a machine here. Any computer can ask under that name.',
    )
    expect(show().row).not.toContain('already a machine')
  })

  it('says that being the same machine is only its own claim', () => {
    const { row } = show({ sameMachineAs: [{ id: 'w1', machineName: 'UT180461' }] })
    expect(row).toContain(
      'It says it is the same machine as UT180461. The studio cannot check that.',
    )
  })

  it('shows the machine’s own name beside a label that says something else', () => {
    expect(show({ label: 'Desk' }).row).toContain('Desk (UT180461, ana)')
    expect(show({ label: 'UT180461' }).row).toContain('UT180461 (ana)')
  })
})
