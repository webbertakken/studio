// Rules: information-architecture.md (Settings holds Agents; States); agent sign-in by code.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { spendWords, spentShare } from '../../hosted/client/KeysAndCaps'
import { Agents, type AgentsApi } from './Agents'

const now = new Date('2026-12-12T12:00:00Z')
const ok = { ok: true as const, value: null }

const login = (userCode: string) => ({
  userCode,
  label: `cli on ${userCode}`,
  status: 'pending' as const,
  createdAt: '2026-12-12T11:58:00Z',
  expiresAt: '2026-12-12T12:10:00Z',
})

const fakeApi = (): AgentsApi => ({ decide: vi.fn(async () => ok), revoke: vi.fn(async () => ok) })

describe('Agents', () => {
  it('puts the code the CLI linked to first and lets it in', async () => {
    const api = fakeApi()
    render(
      <Agents
        logins={[login('AAAA-1111'), login('BBBB-2222')]}
        tokens={[]}
        code="BBBB-2222"
        api={api}
        onChanged={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    expect(screen.getAllByRole('listitem')[0]?.getAttribute('aria-current')).toBe('true')
    await userEvent.click(screen.getAllByRole('button', { name: 'Let it in' })[0]!)
    expect(api.decide).toHaveBeenCalledWith('BBBB-2222', 'approve')
  })

  it('says when the linked code is no longer waiting', () => {
    render(
      <Agents
        logins={[]}
        tokens={[]}
        code="GONE-0000"
        api={fakeApi()}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText(/Code GONE-0000 is not waiting any more/)).toBeDefined()
  })

  it('revokes a token an agent holds', async () => {
    const api = fakeApi()
    render(
      <Agents
        logins={[]}
        tokens={[
          {
            id: 't1',
            label: 'cli on desk',
            uidHash: 'h',
            createdAt: '2026-12-01T00:00:00Z',
            lastUsedAt: null,
            accessExpiresAt: '2026-12-12T13:00:00Z',
            refreshExpiresAt: '2027-01-12T00:00:00Z',
            revokedAt: null,
          },
        ]}
        api={api}
        onChanged={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    expect(screen.getByText(/last used never/)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(api.revoke).toHaveBeenCalledWith('t1')
  })
})

describe('Keys and caps', () => {
  it('reads spend against the cap in euros, at the cap’s rate', () => {
    const provider = { spentMicroUsd: 10_000_000, capCents: 2000 }
    expect(spendWords(provider)).toBe('€9.20 spent of a €20.00 cap')
    expect(spentShare(provider)).toBeCloseTo(0.46)
    expect(spentShare({ spentMicroUsd: 0, capCents: 0 })).toBe(1)
  })
})
