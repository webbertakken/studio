// Rules: information-architecture.md, Navigation: the rail's primary entries and foot; the phone's
// bottom bar keeps at most four entries and More holds the rest.
import { describe, expect, it } from 'vitest'
import type { AppView } from '../shared/apps'
import {
  entryOfAppPage,
  isInMore,
  moreEntries,
  navigation,
  PHONE_BAR_ENTRIES_MAX,
  phoneBarEntries,
  railEntries,
} from './navigation'

const app = (
  id: string,
  status: 'pending' | 'approved' | 'disabled',
  installed = true,
): AppView => ({
  id,
  name: id.toUpperCase(),
  origin: `https://${id}.test`,
  icon: `https://${id}.test/icon.svg`,
  status,
  entries: [
    { id: 'ftd', label: 'Differences', path: '/ftd', game: 'harbour-lights' },
    { id: 'settings', label: 'Game settings', path: '/settings' },
  ],
  destinations: [],
  approvedScopes: [],
  pendingScopes: [],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed,
  allowedMembers: null,
})

/** An app offered in the store, not installed. */
const store = app('minis', 'approved', false)

describe('navigation', () => {
  it('puts Make, the first page, first among the primary entries', () => {
    expect(railEntries('primary')[0]).toMatchObject({ label: 'Make', to: '/' })
  })

  it('keeps Settings in the rail foot', () => {
    expect(railEntries('foot', []).map((entry) => entry.label)).toContain('Settings')
  })

  it('caps the bottom bar and lets More hold every other entry', () => {
    expect(phoneBarEntries().length).toBeLessThanOrEqual(PHONE_BAR_ENTRIES_MAX)
    const everywhere = [...phoneBarEntries(), ...moreEntries([store])]
      .map((entry) => entry.id)
      .toSorted()
    expect(everywhere).toEqual(navigation.map((entry) => entry.id).toSorted())
  })

  it('shows the app store only when an app is offered (connected-apps.md, App store)', () => {
    expect(railEntries('foot', []).map((entry) => entry.id)).not.toContain('apps')
    expect(moreEntries([]).map((entry) => entry.id)).not.toContain('apps')
    expect(railEntries('foot', [store]).map((entry) => entry.id)).toContain('apps')
    expect(moreEntries([store]).map((entry) => entry.id)).toContain('apps')
  })

  it('gives every entry a unique id and path', () => {
    expect(new Set(navigation.map((entry) => entry.id)).size).toBe(navigation.length)
    expect(new Set(navigation.map((entry) => entry.to)).size).toBe(navigation.length)
  })
})

describe('a page of a connected app', () => {
  it('belongs to Games when it is a tool of a game, and to Apps otherwise', () => {
    const apps = [app('minis', 'approved')]
    expect(entryOfAppPage('/apps/minis/ftd/3', apps)).toBe('games')
    expect(entryOfAppPage('/apps/minis/settings', apps)).toBe('apps')
    expect(entryOfAppPage('/apps', apps)).toBeNull()
    expect(entryOfAppPage('/settings/apps', apps)).toBeNull()
  })

  it('is in More on a phone only when its entry is', () => {
    const apps = [app('minis', 'approved')]
    expect(isInMore('/apps/minis/settings', apps)).toBe(true)
    expect(isInMore('/apps/minis/ftd', apps)).toBe(false)
    expect(isInMore('/jobs', apps)).toBe(true)
    expect(isInMore('/games', apps)).toBe(false)
  })

  it('has no entry of its own in the menu', () => {
    const everywhere = [...railEntries('primary'), ...railEntries('foot', [store])]
    expect(everywhere.filter((entry) => entry.to.startsWith('/apps/'))).toEqual([])
  })
})
