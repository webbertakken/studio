import { useState } from 'react'
// Sign in (information-architecture.md, Sign in): the neutral room, one sentence, one pill.
import { DevelopmentSignIn } from 'virtual:development-sign-in-form'
import { Pill } from '../../design/controls'
import { useRoom } from '../../design/useRoom'
import { continueWithGoogle } from '../session'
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

export const SignIn = ({ error }: { error: string | undefined }) => {
  useRoom(null)
  const refusal = signInRefusal(error)
  return (
    <main className="lone-page" id="main">
      <Wordmark />
      <h1 className="type-headline">{refusal ?? signInCopy.lede}</h1>
      <GoogleSignIn label={refusal ? signInCopy.anotherAccount : signInCopy.google} />
      {DevelopmentSignIn ? <DevelopmentSignIn /> : null}
    </main>
  )
}
