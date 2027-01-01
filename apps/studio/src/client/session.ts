// Who is signed in, for the router. Google, the sign-in link and sign-out go through better-auth's client.
import { magicLinkClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { forgetKeptValues } from '../design/kept'
import { SIGN_IN_PAGE, SIGNED_IN_PAGE } from '../shared/signIn'
import { type Me, meSchema, type SignInMethods, signInMethodsSchema } from '../shared/team'
import { telemetry } from '../shared/telemetry'
import { callApi } from './api'
import { createSignedIn } from './signedIn'
import { createSteadyReads } from './steadyReads'

export const authClient = createAuthClient({ basePath: '/api/auth', plugins: [magicLinkClient()] })

/** Whether better-auth did as asked: a refusal is an `error` in its answer, and a studio that is away a throw. */
const did = async (
  what: string,
  ask: () => Promise<{ readonly error: { readonly status: number } | null }>,
): Promise<boolean> => {
  try {
    const { error } = await ask()
    if (error) telemetry.transient('signIn', `${what} was refused`, { status: error.status })
    return !error
  } catch (error) {
    telemetry.transient('signIn', `${what} never reached the studio`, { error })
    return false
  }
}

/** The member signed in, or null when no one is; any other failure throws to the error screen. */
const loadMe = async (): Promise<Me | null> => {
  const result = await callApi('/me', meSchema)
  if (result.ok) return result.value
  if (result.status === 401) return null
  throw new Error(result.error.error)
}

export const signedIn = createSignedIn(loadMe)

/** Every page's read, kept steady while the studio is away. */
export const pageReads = createSteadyReads(signedIn.askAgain)

/** Starts Google sign-in; a refusal comes back to /sign-in?error=… (architecture.md, Admission). */
export const continueWithGoogle = (): Promise<boolean> =>
  did('sign-in with Google', () =>
    authClient.signIn.social({
      provider: 'google',
      callbackURL: SIGNED_IN_PAGE,
      errorCallbackURL: SIGN_IN_PAGE,
    }),
  )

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
export const emailSignInLink = (email: string): Promise<boolean> =>
  did('a sign-in link', () =>
    authClient.signIn.magicLink({
      email,
      callbackURL: SIGNED_IN_PAGE,
      errorCallbackURL: SIGN_IN_PAGE,
    }),
  )

/** Ends the session; false when it failed, and the reader is still signed in. */
export const signOut = async (): Promise<boolean> => {
  const left = await did('sign-out', () => authClient.signOut())
  if (left) {
    signedIn.forget()
    forgetKeptValues()
  }
  return left
}
