// Rules: information-architecture.md, Navigation: the rail's primary entries and foot; the phone's
// bottom bar keeps at most four entries and More holds the rest.
import { describe, expect, it } from 'vitest'
import type { AppView } from '../shared/apps'
import {
  appNavGroups,
  isAppPath,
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
    { id: 'ftd', label: 'Differences', path: '/ftd' },
    { id: 'settings', label: 'Game settings', path: '/settings', section: 'Setup' },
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

describe('appNavGroups', () => {
  it('shows only the apps the person installed', () => {
    expect(appNavGroups([app('minis', 'approved', false)])).toEqual([])
  })

  it('shows approved apps only, each entry at its studio path (connected-apps.md, In the shell)', () => {
    const groups = appNavGroups([
      app('minis', 'approved'),
      app('waits', 'pending'),
      app('off', 'disabled'),
    ])
    expect(groups.map((group) => group.appId)).toEqual(['minis'])
    expect(groups[0]?.entries).toEqual([
      { entryId: 'ftd', label: 'Differences', section: undefined, to: '/apps/minis/ftd' },
      { entryId: 'settings', label: 'Game settings', section: 'Setup', to: '/apps/minis/settings' },
    ])
  })

  it('knows an app path from a studio one', () => {
    expect(isAppPath('/apps/minis/ftd/3')).toBe(true)
    expect(isAppPath('/settings/apps')).toBe(false)
  })
})
