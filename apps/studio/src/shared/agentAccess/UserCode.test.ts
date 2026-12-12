import { describe, expect, it } from 'vitest'
import { USER_CODE_ALPHABET, UserCode } from './UserCode'

describe('UserCode.generate', () => {
  it('draws eight consonants as two hyphenated fours', () => {
    const code = UserCode.generate()
    expect(code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/)
    expect(code.replace('-', '')).toMatch(new RegExp(`^[${USER_CODE_ALPHABET}]{8}$`))
  })
})

describe('UserCode.normalise', () => {
  it('reads lower case, spaces and a missing hyphen', () => {
    expect(UserCode.normalise(' bcdf ghjk ')).toBe('BCDF-GHJK')
    expect(UserCode.normalise('bcdfghjk')).toBe('BCDF-GHJK')
    expect(UserCode.normalise('BCDF-GHJK')).toBe('BCDF-GHJK')
  })

  it('refuses anything else', () => {
    expect(UserCode.normalise('ABCD-EFGH')).toBeNull()
    expect(UserCode.normalise('BCDF-GHJ')).toBeNull()
    expect(UserCode.normalise('')).toBeNull()
  })
})
