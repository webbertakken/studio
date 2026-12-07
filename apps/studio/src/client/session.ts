// Who is signed in, for the router. Google sign-in and sign-out go through better-auth's client.
import { createAuthClient } from 'better-auth/react'
import { type Me, meSchema } from '../shared/team'
import { callApi } from './api'

export const authClient = createAuthClient({ basePath: '/api/auth' })

/** The member signed in, or null when no one is; any other failure throws to the error screen. */
export const loadMe = async (): Promise<Me | null> => {
  const result = await callApi('/me', meSchema)
  if (result.ok) return result.value
  if (result.status === 401) return null
  throw new Error(result.error.error)
}

/** Starts Google sign-in; a refusal comes back to /sign-in?error=… (architecture.md, Admission). */
export const continueWithGoogle = async (): Promise<boolean> => {
  const { error } = await authClient.signIn.social({
    provider: 'google',
    callbackURL: '/',
    errorCallbackURL: '/sign-in',
  })
  return !error
}

export const signOut = async (): Promise<void> => {
  await authClient.signOut()
}
