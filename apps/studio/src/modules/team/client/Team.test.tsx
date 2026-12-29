// Rules: information-architecture.md, Team (in Settings); team.md, Members.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Me, Member, OpenInvite } from '../../../shared/team'
import { Team } from './Team'
import type { TeamApi } from './teamApi'

const owner: Member = {
  id: 'u1',
  name: 'Webber',
  email: 'webber@studio.test',
  image: null,
  role: 'owner',
  joinedAt: 0,
}
const ana: Member = {
  id: 'u2',
  name: 'Ana',
  email: 'ana@studio.test',
  image: null,
  role: 'member',
  joinedAt: 0,
}
const openInvite: OpenInvite = {
  id: 'i1',
  email: 'bo@studio.test',
  role: 'member',
  invitedBy: 'Webber',
  expiresAt: Date.UTC(2026, 11, 14),
}

const ok = { ok: true, value: null } as const

const fakeApi = (overrides: Partial<TeamApi> = {}): TeamApi => ({
  invite: vi.fn<TeamApi['invite']>(async () => ({
    ok: true,
    value: {
      invite: { ...openInvite, email: 'cy@studio.test' },
      link: 'http://localhost:5400/invite/token',
    },
  })),
  revoke: vi.fn<TeamApi['revoke']>(async () => ok),
  changeRole: vi.fn<TeamApi['changeRole']>(async () => ok),
  remove: vi.fn<TeamApi['remove']>(async () => ok),
  ...overrides,
})

const renderTeam = (me: Me, api = fakeApi()) => {
  const onChanged = vi.fn<() => Promise<void>>(async () => undefined)
  render(
    <Team me={me} members={[owner, ana]} invites={[openInvite]} api={api} onChanged={onChanged} />,
  )
  return { api, onChanged }
}

describe('Team', () => {
  it('lets a member read the team without any control', () => {
    renderTeam(ana)
    expect(screen.getByText('ana@studio.test')).toBeDefined()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('shows a new invite link once, with Copy link', async () => {
    const { api, onChanged } = renderTeam(owner)
    await userEvent.type(screen.getByLabelText('E-mail'), 'cy@studio.test')
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }))
    expect(api.invite).toHaveBeenCalledWith('cy@studio.test', 'member')
    expect(screen.getByRole('status').textContent).toContain('http://localhost:5400/invite/token')
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeDefined()
    expect(onChanged).toHaveBeenCalled()
  })

  it('says in the row why an invite could not be revoked', async () => {
    const { onChanged } = renderTeam(
      owner,
      fakeApi({
        revoke: async () => ({
          ok: false,
          status: 0,
          error: { error: 'The studio could not be reached', code: 'unavailable' },
        }),
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: /Revoke the invite/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('The studio could not be reached')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('invites once however often Invite is pressed', async () => {
    const invite = vi.fn<TeamApi['invite']>(() => new Promise(() => undefined))
    renderTeam(owner, fakeApi({ invite }))
    await userEvent.type(screen.getByLabelText('E-mail'), 'cy@studio.test')
    await userEvent.dblClick(screen.getByRole('button', { name: 'Invite' }))
    expect(invite).toHaveBeenCalledOnce()
  })

  it('says the last-owner refusal in the row', async () => {
    const api = fakeApi({
      changeRole: vi.fn<TeamApi['changeRole']>(async () => ({
        ok: false,
        status: 409,
        error: { error: 'The studio needs at least one owner', code: 'last_owner' },
      })),
    })
    renderTeam(owner, api)
    await userEvent.selectOptions(screen.getByLabelText('Role of Webber'), 'member')
    expect(screen.getByRole('alert').textContent).toBe(
      'The studio needs at least one owner. Make someone else an owner first.',
    )
  })

  it('asks before removing, and removes on confirmation', async () => {
    const { api } = renderTeam(owner)
    const [, anaRemove] = screen.getAllByRole('button', { name: 'Remove' })
    await userEvent.click(anaRemove!)
    const confirmation = screen.getByRole('group', { name: 'Remove Ana' })
    expect(confirmation.textContent).toContain('their work stays')
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!)
    expect(api.remove).toHaveBeenCalledWith('u2')
  })

  it('revokes an open invite by name', async () => {
    const { api } = renderTeam(owner)
    await userEvent.click(
      screen.getByRole('button', { name: 'Revoke the invite for bo@studio.test' }),
    )
    expect(api.revoke).toHaveBeenCalledWith('i1')
  })

  it('shows when an invite runs out', () => {
    renderTeam(owner)
    expect(screen.getByText(/until 14 December/)).toBeDefined()
  })
})
