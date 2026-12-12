// Rules: architecture.md (Admission: the owner's further sign-in addresses).
import { describe, expect, it } from 'vitest'
import { ownerProfileMapping, ownerSignInEmailsOf } from './ownerSignInEmails'

const ENV = {
  STUDIO_OWNER_EMAIL: 'owner@example.com',
  STUDIO_OWNER_SIGN_IN_EMAILS: ' Owner.Personal@Gmail.com , not-an-address,',
}

describe('ownerSignInEmailsOf', () => {
  it('reads the further addresses, trimmed and lower-cased, skipping what is no address', () => {
    expect([...ownerSignInEmailsOf(ENV)]).toEqual(['owner.personal@gmail.com'])
  })

  it('is empty when none are set', () => {
    expect(ownerSignInEmailsOf({ STUDIO_OWNER_EMAIL: 'owner@example.com' }).size).toBe(0)
  })
})

describe('ownerProfileMapping', () => {
  it('signs a verified further address in as the owner', () => {
    const mapped = ownerProfileMapping(ENV)({
      email: 'owner.personal@gmail.com',
      email_verified: true,
    })
    expect(mapped).toEqual({ email: 'owner@example.com' })
  })

  it('never maps an address Google has not verified', () => {
    expect(
      ownerProfileMapping(ENV)({ email: 'owner.personal@gmail.com', email_verified: false }),
    ).toEqual({})
  })

  it('leaves any other address, and the owner’s own, as Google gave it', () => {
    const mapping = ownerProfileMapping(ENV)
    expect(mapping({ email: 'stranger@gmail.com', email_verified: true })).toEqual({})
    expect(mapping({ email: 'owner@example.com', email_verified: true })).toEqual({})
  })

  it('maps nothing without an owner', () => {
    const mapping = ownerProfileMapping({ STUDIO_OWNER_SIGN_IN_EMAILS: 'owner.personal@gmail.com' })
    expect(mapping({ email: 'owner.personal@gmail.com', email_verified: true })).toEqual({})
  })
})
