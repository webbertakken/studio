// The sign-in page's words (information-architecture.md, Sign in).

/** The code better-auth carries back when admission refuses (architecture.md, Admission). */
export const NOT_INVITED = 'NOT_INVITED'

export const signInCopy = {
  lede: 'Sign in to make, review and hand on work with your team.',
  google: 'Continue with Google',
  anotherAccount: 'Use another account',
  notInvited: 'This Google account is not invited to this studio. Ask the owner for an invite.',
  unfinished: 'Sign-in did not finish. Try again.',
  couldNotStart: 'Google sign-in could not start. Try again, or ask the owner to check its setup.',
} as const

/** What the page says for the error it was sent back with, if any. */
export const signInRefusal = (error: string | undefined): string | undefined => {
  if (!error) return undefined
  return error === NOT_INVITED ? signInCopy.notInvited : signInCopy.unfinished
}
