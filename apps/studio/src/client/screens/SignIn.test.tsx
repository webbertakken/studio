// Rules: information-architecture.md, Sign in; architecture.md, Admission and Sign in for development.
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderInRouter } from '../../test/renderInRouter'
import type * as Session from '../session'
import { emailSignInLink } from '../session'
import { Invite, UNKNOWN_INVITE } from './Invite'
import { SignIn } from './SignIn'
import { signInCopy } from './signInCopy'

vi.mock('../session', async (load) => ({
  ...(await load<typeof Session>()),
  emailSignInLink: vi.fn(),
}))

const BOTH = { google: true, email: true } as const

describe('SignIn', () => {
  it('offers Google with one sentence', async () => {
    await renderInRouter(<SignIn error={undefined} methods={BOTH} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.lede)
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeDefined()
    expect(document.title).toBe('Sign in · Studio')
  })

  it('says a refusal plainly and offers another account', async () => {
    await renderInRouter(<SignIn error="NOT_INVITED" methods={BOTH} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.notInvited)
    expect(screen.getByRole('button', { name: 'Use another account' })).toBeDefined()
  })

  it('offers only the ways in the studio has', async () => {
    await renderInRouter(<SignIn error={undefined} methods={{ google: false, email: true }} />)
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Email me a link' })).toBeDefined()
  })

  it('says the same for any address once a link is asked for', async () => {
    vi.mocked(emailSignInLink).mockResolvedValueOnce(true)
    await renderInRouter(<SignIn error={undefined} methods={{ google: false, email: true }} />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'anyone@studio.test')
    await userEvent.click(screen.getByRole('button', { name: 'Email me a link' }))
    expect((await screen.findByRole('status')).textContent).toBe(signInCopy.linkOnItsWay)
    expect(emailSignInLink).toHaveBeenCalledWith('anyone@studio.test')
  })

  it('says a spent link plainly', async () => {
    await renderInRouter(<SignIn error="EXPIRED_TOKEN" methods={BOTH} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.linkSpent)
  })

  it('says any other error as an unfinished sign-in', async () => {
    await renderInRouter(<SignIn error="state_not_found" methods={BOTH} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.unfinished)
  })

  it('shows the development form under vite dev, where tests run', async () => {
    await renderInRouter(<SignIn error={undefined} methods={BOTH} />)
    expect(screen.getByLabelText('Sign in for development')).toBeDefined()
  })
})

describe('Invite', () => {
  it('greets with the inviter and the invited e-mail', async () => {
    await renderInRouter(
      <Invite
        greeting={{ email: 'ana@studio.test', invitedBy: 'Webber', state: 'open' }}
        methods={BOTH}
      />,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Webber invited ana@studio.test',
    )
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeDefined()
    expect(screen.getByLabelText<HTMLInputElement>('E-mail').value).toBe('ana@studio.test')
  })

  it.each([
    ['used', /has been used/],
    ['revoked', /was withdrawn/],
    ['expired', /has expired/],
  ] as const)('says a %s invite and asks for a new one', async (state, words) => {
    await renderInRouter(
      <Invite greeting={{ email: 'ana@studio.test', invitedBy: 'Webber', state }} methods={BOTH} />,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(words)
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })

  it('says an unknown link is not valid', async () => {
    await renderInRouter(<Invite greeting={undefined} methods={BOTH} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(UNKNOWN_INVITE)
    expect(document.title).toBe('Invitation · Studio')
  })
})
