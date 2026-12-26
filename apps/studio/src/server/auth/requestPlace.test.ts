// Rules: team.md (Agents): a waiting sign-in says where it was asked from.
import { describe, expect, it } from 'vitest'
import { requestPlace } from './requestPlace'

const from = (cf: unknown, address = '198.51.100.7'): Request =>
  Object.assign(new Request('https://studio.test', { headers: { 'cf-connecting-ip': address } }), {
    cf,
  }) as Request

describe('requestPlace', () => {
  it('names the town and the country', () => {
    expect(requestPlace(from({ city: 'Utrecht', country: 'NL' }))).toBe('Utrecht, NL')
  })

  it('names the country alone, or nothing', () => {
    expect(requestPlace(from({ country: 'NL' }))).toBe('NL')
    expect(requestPlace(from({ city: '' }))).toBeNull()
    expect(requestPlace(from(undefined))).toBeNull()
  })

  it('names nothing for a request another Worker passed on: the place is Cloudflare’s, not the asker’s', () => {
    const cf = { city: 'Frankfurt', country: 'DE' }
    expect(requestPlace(from(cf, '2a06:98c0:3600::103'))).toBeNull()
  })
})
