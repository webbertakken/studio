import { describe, expect, it } from 'vitest'
import { networkOf } from './network'

const from = (address?: string) =>
  networkOf(
    new Request('https://studio.test', {
      headers: address === undefined ? {} : { 'cf-connecting-ip': address },
    }),
  )

describe('networkOf', () => {
  it('is an IPv4 address itself', () => {
    expect(from('192.0.2.7')).toBe('192.0.2.7')
  })

  it('is the /64 of an IPv6 address, however it is written', () => {
    const network = '2001:db8:1:2::/64'
    expect(from('2001:db8:1:2:3:4:5:6')).toBe(network)
    expect(from('2001:DB8:1:2::9')).toBe(network)
    expect(from('2001:0db8:0001:0002:0000:0000:0000:0001')).toBe(network)
    expect(from('2001:db8:1:3::9')).not.toBe(network)
  })

  it('fills in the zeros an address leaves out', () => {
    expect(from('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(from('::1')).toBe('0:0:0:0::/64')
    expect(from('2001:db8::')).toBe('2001:db8:0:0::/64')
  })

  it('is one shared network when Cloudflare names no address, whatever else the caller says', () => {
    expect(from()).toBe('unknown')
    const claimed = new Request('https://studio.test', {
      headers: { 'x-forwarded-for': '192.0.2.7' },
    })
    expect(networkOf(claimed)).toBe('unknown')
  })
})
