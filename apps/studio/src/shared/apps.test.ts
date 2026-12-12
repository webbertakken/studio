// Rules: connected-apps.md (In the shell, Messages).
import { describe, expect, it } from 'vitest'
import { appFrameUrl, parseAppMessage, studioPathOf } from './apps'

const minis = {
  id: 'minis',
  entries: [
    { id: 'home', label: 'Minis', path: '/' },
    { id: 'ftd', label: 'Differences', path: '/studio/ftd' },
    { id: 'settings', label: 'Game settings', path: '/studio/ftd/settings' },
  ],
}

describe('appFrameUrl', () => {
  it('opens an entry at its path on the app origin', () => {
    expect(
      appFrameUrl('https://app.test', { id: 'ftd', label: 'D', path: '/studio/ftd' }, ''),
    ).toBe('https://app.test/studio/ftd')
  })

  it('carries the rest of the studio path after the entry path', () => {
    expect(
      appFrameUrl('https://app.test', { id: 'ftd', label: 'D', path: '/studio/ftd/' }, 'a/b'),
    ).toBe('https://app.test/studio/ftd/a/b')
    expect(appFrameUrl('https://app.test', { id: 'home', label: 'H', path: '/' }, '')).toBe(
      'https://app.test/',
    )
  })
})

describe('studioPathOf', () => {
  it('mirrors an app path under the entry that holds it most closely', () => {
    expect(studioPathOf(minis, 'home', '/studio/ftd/pack-3')).toBe('/apps/minis/ftd/pack-3')
    expect(studioPathOf(minis, 'ftd', '/studio/ftd/settings')).toBe('/apps/minis/settings')
    expect(studioPathOf(minis, 'ftd', '/studio/ftd?pack=2')).toBe('/apps/minis/ftd?pack=2')
  })

  it('never matches an entry by a mere name prefix', () => {
    expect(studioPathOf(minis, 'ftd', '/studio/ftdx')).toBe('/apps/minis/home/studio/ftdx')
  })

  it('stays on the current entry when no entry holds the path', () => {
    const noRoot = { id: 'minis', entries: minis.entries.slice(1) }
    expect(studioPathOf(noRoot, 'ftd', '/elsewhere?x=1')).toBe('/apps/minis/ftd?x=1')
  })
})

describe('parseAppMessage', () => {
  it('reads the four messages an app may post', () => {
    expect(parseAppMessage({ type: 'app:ready', version: '1.2.0' })).toEqual({
      type: 'app:ready',
      version: '1.2.0',
    })
    expect(parseAppMessage({ type: 'app:token' })).toEqual({ type: 'app:token' })
    expect(parseAppMessage({ type: 'app:navigate', path: '/a' })).toEqual({
      type: 'app:navigate',
      path: '/a',
    })
    expect(parseAppMessage({ type: 'app:notify', level: 'info', message: 'Saved' })).toEqual({
      type: 'app:notify',
      level: 'info',
      message: 'Saved',
    })
  })

  it('drops anything else', () => {
    expect(parseAppMessage('app:ready')).toBeUndefined()
    expect(parseAppMessage({ type: 'studio:session' })).toBeUndefined()
    expect(parseAppMessage({ type: 'app:navigate', path: '//evil.test/x' })).toBeUndefined()
    expect(parseAppMessage({ type: 'app:navigate', path: 'https://evil.test' })).toBeUndefined()
    expect(parseAppMessage({ type: 'app:notify', level: 'info', message: ' ' })).toBeUndefined()
  })
})
