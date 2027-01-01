// Rules: connected-apps.md (Manifest).
import { describe, expect, it } from 'vitest'
import { MANIFEST_PATH, parseManifest } from './manifest'

const ORIGIN = 'https://studio-app.minis.gg'

const valid = {
  manifestVersion: 1,
  id: 'minis',
  name: 'Minis',
  origin: ORIGIN,
  icon: `${ORIGIN}/icon.svg`,
  entries: [
    { id: 'ftd', label: 'Find the Differences', path: '/ftd', game: 'harbour-lights' },
    { id: 'settings', label: 'Game settings', path: '/settings' },
  ],
  scopes: ['jobs:run', 'assets:read'],
  destinations: [
    { id: 'games', label: 'Minis games', kinds: ['image'], endpoint: `${ORIGIN}/deliveries` },
  ],
}

const errorsOf = (value: unknown) => {
  const parsed = parseManifest(value, ORIGIN)
  return parsed.ok ? [] : parsed.errors
}

describe('the app manifest', () => {
  it('lives at the well-known path', () => {
    expect(MANIFEST_PATH).toBe('/.well-known/studio-app.json')
  })

  it('reads a valid manifest', () => {
    const parsed = parseManifest(valid, ORIGIN)
    expect(parsed).toEqual({ ok: true, manifest: valid })
  })

  it('reads an origin with a trailing slash as the same origin', () => {
    expect(parseManifest(valid, `${ORIGIN}/`).ok).toBe(true)
  })

  it('names every error at once', () => {
    const errors = errorsOf({ ...valid, id: 'Minis!', manifestVersion: 2, entries: [] })
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('id'),
        expect.stringContaining('manifestVersion'),
        expect.stringContaining('entries'),
      ]),
    )
  })

  it('refuses an origin other than the one it was fetched from', () => {
    expect(errorsOf({ ...valid, origin: 'https://evil.example' })).toEqual([
      'origin: must be https://studio-app.minis.gg, where the manifest was read',
    ])
  })

  it('refuses an icon or a destination off the origin', () => {
    const errors = errorsOf({
      ...valid,
      icon: 'https://cdn.example/icon.svg',
      destinations: [
        { id: 'd', label: 'D', kinds: ['image'], endpoint: 'https://evil.example/in' },
      ],
    })
    expect(errors).toEqual([
      'icon: must be on https://studio-app.minis.gg',
      'destinations.0.endpoint: must be on https://studio-app.minis.gg',
    ])
  })

  it('refuses an entry path that leaves the app', () => {
    expect(
      errorsOf({ ...valid, entries: [{ id: 'x', label: 'X', path: '//evil.example' }] }),
    ).toEqual(['entries.0.path: must be a path on the app, starting with one /'])
  })

  it('refuses a game by a name no house could tell, and passes over fields it does not know', () => {
    const entry = { id: 'x', label: 'X', path: '/x' }
    expect(errorsOf({ ...valid, entries: [{ ...entry, game: 'Harbour Lights' }] })).toHaveLength(1)
    expect(parseManifest({ ...valid, entries: [{ ...entry, section: 'Setup' }] }, ORIGIN)).toEqual({
      ok: true,
      manifest: { ...valid, entries: [entry] },
    })
  })

  it('refuses an unknown scope and the owner-only team:write', () => {
    const errors = errorsOf({ ...valid, scopes: ['jobs:run', 'root', 'team:write'] })
    expect(errors).toHaveLength(2)
    expect(errors.join('\n')).toContain('team:write')
  })

  it('refuses duplicate entry and destination ids', () => {
    const errors = errorsOf({
      ...valid,
      entries: [valid.entries[0], valid.entries[0]],
    })
    expect(errors).toEqual(['entries: ids must be unique (ftd)'])
  })

  it('refuses an http origin outside loopback', () => {
    const http = 'http://studio-app.minis.gg'
    const parsed = parseManifest(
      { ...valid, origin: http, icon: `${http}/i.svg`, destinations: [] },
      http,
    )
    expect(parsed.ok).toBe(false)
    const local = 'http://127.0.0.1:5500'
    expect(
      parseManifest({ ...valid, origin: local, icon: `${local}/i.svg`, destinations: [] }, local)
        .ok,
    ).toBe(true)
  })
})
