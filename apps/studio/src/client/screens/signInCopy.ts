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
  emailLabel: 'E-mail',
  emailLink: 'Email me a link',
  linkOnItsWay: 'If this address may sign in, a link is on its way. It works for 10 minutes.',
  linkNotSent: 'The link could not be asked for. Try again in a minute.',
  linkSpent: 'That sign-in link expired or was used. Ask for a new one.',
} as const

/** The codes better-auth carries back for a sign-in link that no longer works. */
const SPENT_LINK: ReadonlySet<string> = new Set(['INVALID_TOKEN', 'EXPIRED_TOKEN'])

/** What the page says for the error it was sent back with, if any. */
export const signInRefusal = (error: string | undefined): string | undefined => {
  if (!error) return undefined
  if (error === NOT_INVITED) return signInCopy.notInvited
  return SPENT_LINK.has(error) ? signInCopy.linkSpent : signInCopy.unfinished
}
