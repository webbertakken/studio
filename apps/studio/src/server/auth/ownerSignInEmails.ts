/**
 * The owner's further sign-in addresses (team.md, "Admission"): `STUDIO_OWNER_SIGN_IN_EMAILS`, comma separated. A
 * Google account whose verified address is one of them signs in as the owner (`STUDIO_OWNER_EMAIL`), its identity
 * linked to the owner's account, never a new member.
 */

import { telemetry } from '../../shared/telemetry'

export type OwnerSignInEnv = {
  readonly STUDIO_OWNER_EMAIL?: string | undefined
  readonly STUDIO_OWNER_SIGN_IN_EMAILS?: string | undefined
}

/** The part of a Google profile the mapping reads. */
type GoogleProfile = { readonly email?: string; readonly email_verified?: boolean }

const normalised = (address: string): string => address.trim().toLowerCase()

/** The owner's further addresses, normalised; empty when none are set. */
export const ownerSignInEmailsOf = (env: OwnerSignInEnv): ReadonlySet<string> =>
  new Set(
    (env.STUDIO_OWNER_SIGN_IN_EMAILS ?? '')
      .split(',')
      .map(normalised)
      .filter((address) => address.includes('@')),
  )

/** Google's `mapProfileToUser`: a verified further address of the owner becomes the owner's own address. */
export const ownerProfileMapping =
  (env: OwnerSignInEnv) =>
  (profile: GoogleProfile): { email?: string } => {
    const owner = env.STUDIO_OWNER_EMAIL ? normalised(env.STUDIO_OWNER_EMAIL) : null
    const email = profile.email ? normalised(profile.email) : null
    if (!owner || !email || email === owner || !ownerSignInEmailsOf(env).has(email)) return {}
    if (profile.email_verified !== true) {
      telemetry.trace('admission', 'owner address unverified by Google: not mapped', {})
      return {}
    }
    telemetry.trace('admission', 'owner signs in with a further address', {
      domain: email.split('@')[1],
    })
    return { email: owner }
  }
