// Rules: connected-apps.md (Registration): an app's secret is kept sealed at rest.
import { describe, expect, it } from 'vitest'
import { open, seal } from './seal'

const ROOT = 'a-studio-secret-of-at-least-thirty-two-characters'

describe('sealing', () => {
  it('opens what it sealed, and never stores the plain text', async () => {
    const sealed = await seal(ROOT, 'app-secret', 'shh')
    expect(sealed).not.toContain('shh')
    expect(await open(ROOT, 'app-secret', sealed)).toBe('shh')
  })

  it('seals the same text differently every time', async () => {
    expect(await seal(ROOT, 'p', 'x')).not.toBe(await seal(ROOT, 'p', 'x'))
  })

  it('refuses another purpose, another root secret and a tampered value', async () => {
    const sealed = await seal(ROOT, 'app-secret', 'shh')
    await expect(open(ROOT, 'other', sealed)).rejects.toThrow('The operation failed')
    await expect(open(`${ROOT}!`, 'app-secret', sealed)).rejects.toThrow('The operation failed')
    await expect(open(ROOT, 'app-secret', `${sealed.slice(0, -4)}AAAA`)).rejects.toThrow(
      'The operation failed',
    )
    await expect(open(ROOT, 'app-secret', 'nonsense')).rejects.toThrow('not a sealed value')
  })
})
