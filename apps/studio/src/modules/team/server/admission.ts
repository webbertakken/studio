// Admission (architecture.md, Admission): decided at every sign-in, before a session is made.

import type { Role } from '../../../shared/roles'

export type AdmissionFacts = {
  readonly email: string
  readonly emailVerified: boolean
  /** The person's role; null for a removed member, undefined for someone never seen. */
  readonly role: Role | null | undefined
  readonly openInvite: { readonly id: string; readonly role: Role } | undefined
  readonly ownerCount: number
  readonly ownerEmail: string | undefined
}

export type RefusalReason = 'unverified_email' | 'not_invited' | 'owner_not_configured'

export type Admission =
  | { readonly kind: 'member'; readonly role: Role }
  | { readonly kind: 'invited'; readonly role: Role; readonly inviteId: string }
  | { readonly kind: 'first_owner' }
  | { readonly kind: 'refused'; readonly reason: RefusalReason }

/** E-mails compare trimmed and lower-cased. */
export const normaliseEmail = (email: string): string => email.trim().toLowerCase()

export const decideAdmission = (facts: AdmissionFacts): Admission => {
  if (!facts.emailVerified) return { kind: 'refused', reason: 'unverified_email' }
  if (facts.role) return { kind: 'member', role: facts.role }
  if (facts.openInvite) {
    return { kind: 'invited', role: facts.openInvite.role, inviteId: facts.openInvite.id }
  }
  if (facts.ownerCount > 0) return { kind: 'refused', reason: 'not_invited' }
  const ownerEmail = facts.ownerEmail ? normaliseEmail(facts.ownerEmail) : ''
  if (!ownerEmail) return { kind: 'refused', reason: 'owner_not_configured' }
  if (normaliseEmail(facts.email) === ownerEmail) return { kind: 'first_owner' }
  return { kind: 'refused', reason: 'not_invited' }
}
