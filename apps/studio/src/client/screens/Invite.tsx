// An invite link (information-architecture.md, Sign in): it greets, then signs in by the ways the studio offers.
import { Link } from '@tanstack/react-router'
import { DevelopmentSignIn } from 'virtual:development-sign-in-form'
import { useRoom } from '../../design/useRoom'
import type { InviteGreeting, InviteState, SignInMethods } from '../../shared/team'
import { useTabName } from '../../shell/useTabName'
import { EmailSignIn, GoogleSignIn, Wordmark } from './SignIn'
import { signInCopy } from './signInCopy'

const closedCopy: Record<Exclude<InviteState, 'open'>, string> = {
  used: 'This invite has been used. Sign in, or ask the owner for a new one.',
  revoked: 'This invite was withdrawn. Ask the owner for a new one.',
  expired: 'This invite has expired. Ask the owner for a new one.',
}

export const UNKNOWN_INVITE = 'This invite link is not valid. Ask the owner for a new one.'

export const Invite = ({
  greeting,
  methods,
}: {
  greeting: InviteGreeting | undefined
  methods: SignInMethods
}) => {
  useRoom(null)
  useTabName('Invitation')
  if (!greeting || greeting.state !== 'open') {
    const words =
      greeting && greeting.state !== 'open' ? closedCopy[greeting.state] : UNKNOWN_INVITE
    return (
      <main className="lone-page" id="main">
        <Wordmark />
        <h1 className="type-headline">{words}</h1>
        <Link className="text-link" to="/sign-in">
          Sign in
        </Link>
      </main>
    )
  }
  return (
    <main className="lone-page" id="main">
      <Wordmark />
      <h1 className="type-headline">
        {greeting.invitedBy} invited {greeting.email}
      </h1>
      <p className="quiet">Sign in with that e-mail to join the studio.</p>
      {methods.google ? <GoogleSignIn label={signInCopy.google} /> : null}
      {methods.email ? <EmailSignIn email={greeting.email} primary={!methods.google} /> : null}
      {DevelopmentSignIn ? <DevelopmentSignIn email={greeting.email} /> : null}
    </main>
  )
}
