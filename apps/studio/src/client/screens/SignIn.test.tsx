// Rules: information-architecture.md, Sign in; architecture.md, Admission and Sign in for development.
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderInRouter } from '../../test/renderInRouter'
import { Invite, UNKNOWN_INVITE } from './Invite'
import { SignIn } from './SignIn'
import { signInCopy } from './signInCopy'

describe('SignIn', () => {
  it('offers Google with one sentence', async () => {
    await renderInRouter(<SignIn error={undefined} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.lede)
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeDefined()
  })

  it('says a refusal plainly and offers another account', async () => {
    await renderInRouter(<SignIn error="NOT_INVITED" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.notInvited)
    expect(screen.getByRole('button', { name: 'Use another account' })).toBeDefined()
  })

  it('says any other error as an unfinished sign-in', async () => {
    await renderInRouter(<SignIn error="state_not_found" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(signInCopy.unfinished)
  })

  it('shows the development form under vite dev, where tests run', async () => {
    await renderInRouter(<SignIn error={undefined} />)
    expect(screen.getByLabelText('Sign in for development')).toBeDefined()
  })
})

describe('Invite', () => {
  it('greets with the inviter and the invited e-mail', async () => {
    await renderInRouter(
      <Invite greeting={{ email: 'ana@studio.test', invitedBy: 'Webber', state: 'open' }} />,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Webber invited ana@studio.test',
    )
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeDefined()
  })

  it.each([
    ['used', /has been used/],
    ['revoked', /was withdrawn/],
    ['expired', /has expired/],
  ] as const)('says a %s invite and asks for a new one', async (state, words) => {
    await renderInRouter(
      <Invite greeting={{ email: 'ana@studio.test', invitedBy: 'Webber', state }} />,
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(words)
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })

  it('says an unknown link is not valid', async () => {
    await renderInRouter(<Invite greeting={undefined} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(UNKNOWN_INVITE)
  })
})
