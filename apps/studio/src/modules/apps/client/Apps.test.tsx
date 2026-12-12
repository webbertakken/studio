// Rules: connected-apps.md (Registration); information-architecture.md (Settings holds Apps).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AppView } from '../../../shared/apps'
import type { Me } from '../../../shared/team'
import { Apps } from './Apps'
import type { AppsApi } from './appsApi'

const owner: Me = { id: 'u1', name: 'Webber', email: 'w@studio.test', image: null, role: 'owner' }
const member: Me = { ...owner, id: 'u2', role: 'member' }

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
  ...overrides,
})

describe('Apps', () => {
  it('lets the owner approve an app and shows its signing secret once', async () => {
    const api = fakeApi()
    const onChanged = vi.fn(async () => undefined)
    render(<Apps me={owner} apps={[pending]} api={api} onChanged={onChanged} />)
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
    render(<Apps me={owner} apps={[]} api={api} onChanged={vi.fn(async () => undefined)} />)
    await userEvent.type(screen.getByLabelText('App origin'), 'https://bad.test')
    await userEvent.click(screen.getByRole('button', { name: 'Add app' }))
    expect((await screen.findByRole('alert')).textContent).toContain('id: must be a lowercase slug')
  })

  it('asks before removing an app', async () => {
    const api = fakeApi()
    render(
      <Apps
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
})
