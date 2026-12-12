import { describe, expect, it } from 'vitest'
import { aPlayerUid } from '../kernel/testing'
import { newSecret, uidHash } from './secrets'

describe('newSecret', () => {
  it('prefixes 43 base64url characters', () => {
    const secret = newSecret('msa_')
    expect(secret).toMatch(/^msa_[\w-]{43}$/)
  })

  it('never repeats', () => {
    expect(newSecret('x')).not.toBe(newSecret('x'))
  })
})

describe('uidHash', () => {
  it('is the first 8 hex characters of the hash', async () => {
    expect(await uidHash(aPlayerUid('abc'))).toBe('ba7816bf')
  })
})
