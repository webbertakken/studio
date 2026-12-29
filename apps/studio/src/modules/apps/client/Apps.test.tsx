// Rules: connected-apps.md (Registration); information-architecture.md (Settings holds Apps).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AppView } from '../../../shared/apps'
import type { Me, Member } from '../../../shared/team'
import { Apps } from './Apps'
import type { AppsApi } from './appsApi'

const owner: Me = { id: 'u1', name: 'Webber', email: 'w@studio.test', image: null, role: 'owner' }
const member: Me = { ...owner, id: 'u2', role: 'member' }

const team: ReadonlyArray<Member> = [
  { ...owner, joinedAt: 0 },
  { ...member, name: 'Fish', joinedAt: 0 },
  { ...member, id: 'u3', name: 'Kai', joinedAt: 0 },
]

const pending: AppView = {
  id: 'minis',
  name: 'Minis',
  origin: 'https://app.test',
  icon: 'https://app.test/icon.svg',
  status: 'pending',
  entries: [{ id: 'ftd', label: 'Differences', path: '/ftd' }],
  destinations: [
    { id: 'games', label: 'Games', kinds: ['image'], endpoint: 'https://app.test/in' },
  ],
  approvedScopes: [],
  pendingScopes: ['jobs:run'],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed: false,
  allowedMembers: [],
}

const fakeApi = (overrides: Partial<AppsApi> = {}): AppsApi => ({
  add: vi.fn(async () => ({ ok: true as const, value: pending })),
  approve: vi.fn(async () => ({
    ok: true as const,
    value: { app: { ...pending, status: 'approved' as const }, secret: 'a'.repeat(64) },
  })),
  reread: vi.fn(async () => ({ ok: true as const, value: pending })),
  rotateSecret: vi.fn(async () => ({ ok: true as const, value: { secret: 'b'.repeat(64) } })),
  setEnabled: vi.fn(async () => ({ ok: true as const, value: pending })),
  remove: vi.fn(async () => ({ ok: true as const, value: null })),
  handToken: vi.fn(),
  install: vi.fn(async () => ({ ok: true as const, value: null })),
  uninstall: vi.fn(async () => ({ ok: true as const, value: null })),
  allow: vi.fn(async () => ({ ok: true as const, value: null })),
  withdraw: vi.fn(async () => ({ ok: true as const, value: null })),
  ...overrides,
})

describe('Apps', () => {
  it('lets the owner approve an app and shows its signing secret once', async () => {
    const api = fakeApi()
    const onChanged = vi.fn(async () => undefined)
    render(<Apps members={team} me={owner} apps={[pending]} api={api} onChanged={onChanged} />)
    expect(screen.getByText(/Waiting for approval/)).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(api.approve).toHaveBeenCalledWith('minis')
    expect(screen.getByText('a'.repeat(64))).toBeDefined()
    expect(onChanged).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('a'.repeat(64))).toBeNull()
  })

  it('names every manifest problem when an app cannot be added', async () => {
    const api = fakeApi({
      add: vi.fn(async () => ({
        ok: false as const,
        status: 422,
        error: { error: 'id: must be a lowercase slug', code: 'invalid_manifest' as const },
      })),
    })
    render(
      <Apps
        members={team}
        me={owner}
        apps={[]}
        api={api}
        onChanged={vi.fn(async () => undefined)}
      />,
    )
    await userEvent.type(screen.getByLabelText('App origin'), 'https://bad.test')
    await userEvent.click(screen.getByRole('button', { name: 'Add app' }))
    expect((await screen.findByRole('alert')).textContent).toContain('id: must be a lowercase slug')
  })

  it('asks before removing an app', async () => {
    const api = fakeApi()
    render(
      <Apps
        members={team}
        me={owner}
        apps={[{ ...pending, status: 'approved', pendingScopes: [] }]}
        api={api}
        onChanged={vi.fn(async () => undefined)}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(api.remove).not.toHaveBeenCalled()
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!)
    expect(api.remove).toHaveBeenCalledWith('minis')
  })

  it('shows members the apps without any control', () => {
    render(
      <Apps
        members={team}
        me={member}
        apps={[{ ...pending, status: 'approved' }]}
        api={fakeApi()}
        onChanged={vi.fn(async () => undefined)}
      />,
    )
    expect(screen.getByText('Minis')).toBeDefined()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByLabelText('App origin')).toBeNull()
  })

  it('lets the owner choose who may install an approved app, the owner left out', async () => {
    const api = fakeApi()
    const onChanged = vi.fn(async () => undefined)
    render(
      <Apps
        members={team}
        me={owner}
        apps={[{ ...pending, status: 'approved', pendingScopes: [], allowedMembers: ['u3'] }]}
        api={api}
        onChanged={onChanged}
      />,
    )
    const who = screen.getByRole('group', { name: 'Who may install Minis' })
    expect(within(who).queryByLabelText('Webber')).toBeNull()
    expect(within(who).getByRole<HTMLInputElement>('switch', { name: 'Kai' }).checked).toBe(true)
    await userEvent.click(within(who).getByLabelText('Fish'))
    expect(api.allow).toHaveBeenCalledWith('minis', 'u2')
    await userEvent.click(within(who).getByLabelText('Kai'))
    expect(api.withdraw).toHaveBeenCalledWith('minis', 'u3')
    expect(onChanged).toHaveBeenCalledTimes(2)
  })

  it("asks no one about a pending app's people", () => {
    render(
      <Apps
        members={team}
        me={owner}
        apps={[pending]}
        api={fakeApi()}
        onChanged={vi.fn(async () => undefined)}
      />,
    )
    expect(screen.queryByRole('group', { name: /Who may install/ })).toBeNull()
  })
})
