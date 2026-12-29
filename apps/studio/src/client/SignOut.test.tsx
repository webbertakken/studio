// Rules: information-architecture.md, What a press does.
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderInRouter } from '../test/renderInRouter'
import type * as Session from './session'
import { signOut } from './session'
import { SignOut } from './SignOut'

vi.mock('./session', async (load) => ({
  ...(await load<typeof Session>()),
  signOut: vi.fn(),
}))

const press = () => userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

describe('SignOut', () => {
  it('says that the reader is still signed in when it fails', async () => {
    vi.mocked(signOut).mockResolvedValue(false)
    await renderInRouter(<SignOut />)
    await press()
    expect((await screen.findByRole('alert')).textContent).toContain('still signed in')
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveProperty('disabled', false)
  })

  it('takes the words back once it works', async () => {
    vi.mocked(signOut).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await renderInRouter(<SignOut />)
    await press()
    await screen.findByRole('alert')
    await press()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
