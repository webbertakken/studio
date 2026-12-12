import { describe, expect, it } from 'vitest'
import { studioCorsOrigin } from './corsOrigin'

describe('studioCorsOrigin', () => {
  it('echoes loopback origins for local development', () => {
    expect(studioCorsOrigin('http://localhost:5200')).toBe('http://localhost:5200')
    expect(studioCorsOrigin('http://127.0.0.1:3013')).toBe('http://127.0.0.1:3013')
  })

  it('echoes minis.gg and its subdomains', () => {
    expect(studioCorsOrigin('https://minis.gg')).toBe('https://minis.gg')
    expect(studioCorsOrigin('https://studio.minis.gg')).toBe('https://studio.minis.gg')
  })

  it('echoes our own Workers preview deployments', () => {
    expect(studioCorsOrigin('https://studio-preview.webber.workers.dev')).toBe(
      'https://studio-preview.webber.workers.dev',
    )
  })

  it('never echoes another account on workers.dev', () => {
    expect(studioCorsOrigin('https://evil.attacker.workers.dev')).toBe('https://minis.gg')
    expect(studioCorsOrigin('https://attacker.workers.dev')).toBe('https://minis.gg')
  })

  it('answers minis.gg for a missing or foreign origin', () => {
    expect(studioCorsOrigin('')).toBe('https://minis.gg')
    expect(studioCorsOrigin('https://example.com')).toBe('https://minis.gg')
  })
})
