// Sign in (information-architecture.md, Sign in): the neutral room, one sentence, and the ways in the studio offers.
import { type FormEvent, useId, useState } from 'react'
import { DevelopmentSignIn } from 'virtual:development-sign-in-form'
import { Pill } from '../../design/controls'
import { useRoom } from '../../design/useRoom'
import type { SignInMethods } from '../../shared/team'
import { useTabName } from '../../shell/useTabName'
import { continueWithGoogle, emailSignInLink } from '../session'
import { signInCopy, signInRefusal } from './signInCopy'

export const Wordmark = () => (
  <p className="wordmark">
    <span className="brand-mark" aria-hidden="true" />
    Studio
  </p>
)

export const GoogleSignIn = ({ label }: { label: string }) => {
  const [failed, setFailed] = useState(false)
  const [starting, setStarting] = useState(false)
  const start = async () => {
    setStarting(true)
    setFailed(!(await continueWithGoogle()))
    setStarting(false)
  }
  return (
    <>
      <Pill variant="primary" disabled={starting} onClick={() => void start()}>
        {label}
      </Pill>
      {failed ? <p role="alert">{signInCopy.couldNotStart}</p> : null}
    </>
  )
}

/** The e-mail field that asks for a sign-in link; it says the same whoever the address is. */
export const EmailSignIn = ({
  email: suggested = '',
  primary = false,
}: {
  email?: string
  /** The way in the page leads with, when Google is not offered. */
  primary?: boolean
}) => {
  const fieldId = useId()
  const [email, setEmail] = useState(suggested)
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<
    { readonly words: string; readonly failed: boolean } | undefined
  >()
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAsking(true)
    const asked = await emailSignInLink(email.trim())
    setSaid(
      asked
        ? { words: signInCopy.linkOnItsWay, failed: false }
        : { words: signInCopy.linkNotSent, failed: true },
    )
    setAsking(false)
  }
  return (
    <form className="email-sign-in" onSubmit={(event) => void submit(event)}>
      <label className="type-label quiet" htmlFor={fieldId}>
        {signInCopy.emailLabel}
      </label>
      <div className="email-sign-in-row">
        <input
          id={fieldId}
          className="field"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Pill type="submit" variant={primary ? 'primary' : 'secondary'} disabled={asking}>
          {signInCopy.emailLink}
        </Pill>
      </div>
      {said ? <p role={said.failed ? 'alert' : 'status'}>{said.words}</p> : null}
    </form>
  )
}

export const SignIn = ({
  error,
  methods,
}: {
  error: string | undefined
  methods: SignInMethods
}) => {
  useRoom(null)
  useTabName('Sign in')
  const refusal = signInRefusal(error)
  return (
    <main className="lone-page" id="main">
      <Wordmark />
      <h1 className="type-headline">{refusal ?? signInCopy.lede}</h1>
      {methods.google ? (
        <GoogleSignIn label={refusal ? signInCopy.anotherAccount : signInCopy.google} />
      ) : null}
      {methods.email ? <EmailSignIn primary={!methods.google} /> : null}
      {DevelopmentSignIn ? <DevelopmentSignIn /> : null}
    </main>
  )
}
