// Sign in for development (architecture.md): a quiet second form under `vite dev` only; a build
// swaps this module for nothing (build/developmentSignInPlugin.ts).
import { useRouter } from '@tanstack/react-router'
import { type FormEvent, useId, useState } from 'react'
import { Pill } from '../../design/controls'
import { commandApi, jsonBody } from '../api'
import { signedIn } from '../session'

export const DevelopmentSignIn = ({ email: suggested = '' }: { email?: string }) => {
  const router = useRouter()
  const fieldId = useId()
  const [email, setEmail] = useState(suggested)
  const [refusal, setRefusal] = useState<string | undefined>()
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const result = await commandApi('/development/sign-in', {
      method: 'POST',
      ...jsonBody({ email }),
    })
    if (!result.ok) {
      setRefusal(
        result.status === 403 ? 'That e-mail is not invited to this studio.' : result.error.error,
      )
      return
    }
    signedIn.forget()
    await router.invalidate()
    await router.navigate({ to: '/' })
  }
  return (
    <form className="development-sign-in" onSubmit={(event) => void submit(event)}>
      <label className="type-label quiet" htmlFor={fieldId}>
        Sign in for development
      </label>
      <div className="development-sign-in-row">
        <input
          id={fieldId}
          className="field"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Pill type="submit">Sign in</Pill>
      </div>
      {refusal ? <p role="alert">{refusal}</p> : null}
    </form>
  )
}
