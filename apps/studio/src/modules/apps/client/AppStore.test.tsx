// Rules: connected-apps.md (App store): the apps offered to a person, each installed or removed by them.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AppView } from '../../../shared/apps'
import { AppStore, type StoreApi } from './AppStore'

const minis: AppView = {
  id: 'minis',
  name: 'Minis',
  origin: 'https://app.test',
  icon: 'https://app.test/icon.svg',
  status: 'approved',
  entries: [
    { id: 'ftd', label: 'Find the Differences', path: '/ftd' },
    { id: 'glimpse', label: 'Glimpse', path: '/glimpse' },
  ],
  destinations: [],
  approvedScopes: ['jobs:run'],
  pendingScopes: [],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed: false,
  allowedMembers: null,
}

const fakeApi = (overrides: Partial<StoreApi> = {}): StoreApi => ({
  install: vi.fn(async () => ({ ok: true as const, value: null })),
  uninstall: vi.fn(async () => ({ ok: true as const, value: null })),
  ...overrides,
})

const renderStore = (apps: ReadonlyArray<AppView>, api = fakeApi(), owner = false) => {
  const onChanged = vi.fn(async () => undefined)
  render(<AppStore apps={apps} owner={owner} api={api} onChanged={onChanged} />)
  return { api, onChanged }
}

describe('AppStore', () => {
  it('lists each offered app with what it adds, and installs it', async () => {
    const { api, onChanged } = renderStore([minis])
    const row = screen.getByRole('listitem')
    expect(within(row).getByText('Minis')).toBeTruthy()
    expect(within(row).getByText('Find the Differences, Glimpse')).toBeTruthy()
    await userEvent.click(within(row).getByRole('button', { name: 'Install Minis' }))
    expect(api.install).toHaveBeenCalledWith('minis')
    expect(onChanged).toHaveBeenCalled()
  })

  it('removes an installed app', async () => {
    const { api } = renderStore([{ ...minis, installed: true }])
    expect(screen.getByText('Installed')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Remove Minis' }))
    expect(api.uninstall).toHaveBeenCalledWith('minis')
  })

  it('lists approved apps only', () => {
    renderStore([minis, { ...minis, id: 'draft', name: 'Draft', status: 'pending' }])
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('says why an install was refused', async () => {
    renderStore(
      [minis],
      fakeApi({
        install: vi.fn(async () => ({
          ok: false as const,
          status: 403,
          error: {
            error: 'The owner has not offered you minis yet',
            code: 'app_not_allowed' as const,
          },
        })),
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Install Minis' }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'The owner has not offered you minis yet',
    )
  })

  it('says who offers apps when none is offered', () => {
    renderStore([])
    expect(screen.getByText(/No apps are offered to you yet/)).toBeTruthy()
  })

  it('sends the owner to Settings when no app is approved', () => {
    renderStore([], fakeApi(), true)
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy()
  })
})
