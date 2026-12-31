// Rules: docs/specs/012-reports/reports.md, Its version.
import { describe, expect, it } from 'vitest'
import { isVersion } from '../src/shared/reports/version'
import { releaseOf, releasePlugin } from './releasePlugin'

describe('the release that is built', () => {
  it('is the commit as people name it, which Reflex takes for a version', () => {
    const release = releaseOf('596d974f0c1b2a3948576a6b7c8d9e0f12345678\n')
    expect(release).toBe('596d974')
    expect(isVersion(release)).toBe(true)
  })

  it('is told to the Worker as a constant, and to the page in its HTML alone', () => {
    const { configEnvironment, transformIndexHtml } = releasePlugin('596d974')
    if (typeof configEnvironment !== 'function' || typeof transformIndexHtml !== 'function')
      throw new Error('the plugin has no hooks')
    const told = (name: string) =>
      Reflect.apply(configEnvironment, undefined, [name, {}, {}]) as unknown
    expect(told('takken_studio')).toEqual({ define: { STUDIO_RELEASE: '"596d974"' } })
    expect(told('client')).toBeUndefined()
    expect(Reflect.apply(transformIndexHtml, undefined, ['', {}])).toMatchObject([
      { tag: 'meta', attrs: { name: 'studio-release', content: '596d974' } },
    ])
  })
})
