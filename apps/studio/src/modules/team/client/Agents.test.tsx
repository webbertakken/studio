// Rules: information-architecture.md (Settings holds Agents; States); agent sign-in by code.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentLoginView } from '../../../shared/agentAccess/wire'
import { spendWords, spentShare } from '../../hosted/client/KeysAndCaps'
import { Agents, type AgentsApi, loadAgents } from './Agents'

const now = new Date('2026-12-12T12:00:00Z')
const ok = { ok: true as const, value: null }

const login = (userCode: string): AgentLoginView => ({
  userCode,
  label: `cli on ${userCode}`,
  askedFrom: 'Utrecht, NL',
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
    const [first, second] = screen.getAllByRole('listitem')
    expect(first?.getAttribute('aria-current')).toBe('true')
    expect(first?.textContent).toContain('from Utrecht, NL')
    expect(first?.textContent).toContain('It will act as you in the studio.')
    // A sign-in whose code nobody brought is never one press away.
    expect(second?.textContent).toContain('Not yours? Ignore it.')
    await userEvent.click(screen.getByRole('button', { name: 'Let it in' }))
    expect(api.decide).toHaveBeenCalledWith('BBBB-2222', 'approve')
  })

  it('lets nothing in without a code, but asks for one', () => {
    render(
      <Agents
        logins={[{ ...login('AAAA-1111'), askedFrom: null }]}
        tokens={[]}
        api={fakeApi()}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Let it in' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Turn away' })).toBeNull()
    expect(screen.getByText(/from an unknown place/)).toBeDefined()
    expect(screen.getByLabelText('The code your agent printed')).toBeDefined()
  })

  it('knows the linked sign-in however its code was typed', () => {
    render(
      <Agents
        logins={[login('BBBB-2222')]}
        tokens={[]}
        code="bbbb2222"
        linked={login('BBBB-2222')}
        api={fakeApi()}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByRole('button', { name: 'Let it in' })).toBeDefined()
  })

  it.each([
    ['approved', /Code DONE-0000 is let in/],
    ['spent', /Code DONE-0000 is let in/],
    ['denied', /Code DONE-0000 was turned away/],
    ['expired', /Code DONE-0000 expired\. Run the sign-in again/],
  ] as const)('says what became of a linked code that is %s', (status, line) => {
    render(
      <Agents
        logins={[]}
        tokens={[]}
        code="DONE-0000"
        linked={{ ...login('DONE-0000'), status }}
        api={fakeApi()}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText(line)).toBeDefined()
    expect(screen.queryByText(/not waiting any more/)).toBeNull()
  })

  it('says when no sign-in has the linked code', () => {
    render(
      <Agents
        logins={[]}
        tokens={[]}
        code="GONE-0000"
        linked={null}
        api={fakeApi()}
        onChanged={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText(/No sign-in has code GONE-0000\. Run the sign-in again/)).toBeDefined()
  })

  it('tells after letting the linked code in that the agent is in', async () => {
    const pending = login('LIVE-0000')
    const view = (linked: AgentLoginView) => (
      <Agents
        logins={linked.status === 'pending' ? [linked] : []}
        tokens={[]}
        code="LIVE-0000"
        linked={linked}
        api={fakeApi()}
        onChanged={vi.fn(async () => undefined)}
        now={now}
      />
    )
    const { rerender } = render(view(pending))
    expect(screen.queryByRole('status')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Let it in' }))
    rerender(view({ ...pending, status: 'approved' }))
    expect(screen.getByText(/Code LIVE-0000 is let in/)).toBeDefined()
    expect(screen.queryByText(/Run the sign-in again/)).toBeNull()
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

describe('loadAgents', () => {
  afterEach(() => vi.unstubAllGlobals())

  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  const studio = (byCode: () => Response) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        if (path.endsWith('/agents/logins')) return answer(200, { logins: [] })
        if (path.endsWith('/agents/tokens')) return answer(200, { tokens: [] })
        return byCode()
      }),
    )

  it('reads the linked sign-in whatever its status', async () => {
    studio(() => answer(200, { login: { ...login('DONE-0000'), status: 'spent' } }))
    const loaded = await loadAgents('DONE-0000')
    expect(loaded.linked?.status).toBe('spent')
    expect(fetch).toHaveBeenCalledWith('/api/v1/agents/logins/by-code/DONE-0000', expect.anything())
  })

  it('reads a code no sign-in has as null', async () => {
    studio(() => answer(404, { error: 'No sign-in request with that code' }))
    expect((await loadAgents('GONE-0000')).linked).toBeNull()
  })

  it('fails when the linked sign-in cannot be read', async () => {
    studio(() => answer(503, { error: 'The studio is busy' }))
    await expect(loadAgents('BUSY-0000')).rejects.toThrow('The studio is busy')
  })

  it('asks for no linked sign-in without a code', async () => {
    studio(() => answer(500, {}))
    expect((await loadAgents()).linked).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
