// Rules: team.md (Agents): a waiting sign-in says where it was asked from.
import { describe, expect, it } from 'vitest'
import { requestPlace } from './requestPlace'

const from = (cf: unknown): Request =>
  Object.assign(new Request('https://studio.test'), { cf }) as Request

describe('requestPlace', () => {
  it('names the town and the country', () => {
    expect(requestPlace(from({ city: 'Utrecht', country: 'NL' }))).toBe('Utrecht, NL')
  })

  it('names the country alone, or nothing', () => {
    expect(requestPlace(from({ country: 'NL' }))).toBe('NL')
    expect(requestPlace(from({ city: '' }))).toBeNull()
    expect(requestPlace(from(undefined))).toBeNull()
  })
})
