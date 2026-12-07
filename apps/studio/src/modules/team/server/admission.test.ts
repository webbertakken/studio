// Rules: architecture.md, Admission; team.md, Members.
import { describe, expect, it } from 'vitest'
import { type AdmissionFacts, decideAdmission, normaliseEmail } from './admission'

const stranger: AdmissionFacts = {
  email: 'ana@example.com',
  emailVerified: true,
  role: undefined,
  openInvite: undefined,
  ownerCount: 1,
  ownerEmail: 'webber@example.com',
}

describe('decideAdmission', () => {
  it('admits a person with a role', () => {
    expect(decideAdmission({ ...stranger, role: 'member' })).toEqual({
      kind: 'member',
      role: 'member',
    })
  })

  it('refuses a removed member who has no open invite', () => {
    expect(decideAdmission({ ...stranger, role: null })).toEqual({
      kind: 'refused',
      reason: 'not_invited',
    })
  })

  it('admits an open invite with its role, also for a removed member', () => {
    const openInvite = { id: 'invite-1', role: 'owner' as const }
    expect(decideAdmission({ ...stranger, role: null, openInvite })).toEqual({
      kind: 'invited',
      role: 'owner',
      inviteId: 'invite-1',
    })
  })

  it('refuses anyone uninvited once the studio has an owner', () => {
    expect(decideAdmission({ ...stranger, email: 'webber@example.com' })).toEqual({
      kind: 'refused',
      reason: 'not_invited',
    })
  })

  it('makes the configured e-mail the first owner, ignoring case and spaces', () => {
    expect(decideAdmission({ ...stranger, email: ' Webber@Example.com ', ownerCount: 0 })).toEqual({
      kind: 'first_owner',
    })
  })

  it('refuses any other first sign-in', () => {
    expect(decideAdmission({ ...stranger, ownerCount: 0 })).toEqual({
      kind: 'refused',
      reason: 'not_invited',
    })
  })

  it('refuses every first sign-in when no owner e-mail is configured', () => {
    for (const ownerEmail of [undefined, '', '  ']) {
      expect(decideAdmission({ ...stranger, ownerCount: 0, ownerEmail })).toEqual({
        kind: 'refused',
        reason: 'owner_not_configured',
      })
    }
  })

  it('refuses an unverified e-mail, even a member', () => {
    expect(decideAdmission({ ...stranger, role: 'owner', emailVerified: false })).toEqual({
      kind: 'refused',
      reason: 'unverified_email',
    })
  })
})

describe('normaliseEmail', () => {
  it('trims and lower-cases', () => {
    expect(normaliseEmail('  Ana@Example.COM ')).toBe('ana@example.com')
  })
})
