// Who is signed in, for the router. Google, the sign-in link and sign-out go through better-auth's client.
import { magicLinkClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { type Me, meSchema, type SignInMethods, signInMethodsSchema } from '../shared/team'
import { telemetry } from '../shared/telemetry'
import { callApi } from './api'

export const authClient = createAuthClient({ basePath: '/api/auth', plugins: [magicLinkClient()] })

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

/** The ways in this studio offers; unreadable, both are offered and the refusal tells. */
export const loadSignInMethods = async (): Promise<SignInMethods> => {
  const result = await callApi('/sign-in/methods', signInMethodsSchema)
  if (result.ok) return result.value
  telemetry.degraded('signIn', 'sign-in methods unreadable; offering both', {
    status: result.status,
  })
  return { google: true, email: true }
}

/** Asks for a sign-in link by e-mail (architecture.md, Sign-in link by e-mail); false when the ask failed. */
export const emailSignInLink = async (email: string): Promise<boolean> => {
  const { error } = await authClient.signIn.magicLink({
    email,
    callbackURL: '/',
    errorCallbackURL: '/sign-in',
  })
  return !error
}

export const signOut = async (): Promise<void> => {
  await authClient.signOut()
}
