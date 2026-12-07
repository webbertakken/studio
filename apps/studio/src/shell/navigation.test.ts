// Rules: information-architecture.md, Navigation: the rail's primary entries and foot; the phone's
// bottom bar keeps at most four entries and More holds the rest.
import { describe, expect, it } from 'vitest'
import {
  moreEntries,
  navigation,
  PHONE_BAR_ENTRIES_MAX,
  phoneBarEntries,
  railEntries,
} from './navigation'

describe('navigation', () => {
  it('puts Home first among the primary entries', () => {
    expect(railEntries('primary')[0]?.label).toBe('Home')
  })

  it('keeps Settings in the rail foot', () => {
    expect(railEntries('foot').map((entry) => entry.label)).toContain('Settings')
  })

  it('caps the bottom bar and lets More hold every other entry', () => {
    expect(phoneBarEntries().length).toBeLessThanOrEqual(PHONE_BAR_ENTRIES_MAX)
    const everywhere = [...phoneBarEntries(), ...moreEntries()].map((entry) => entry.id).toSorted()
    expect(everywhere).toEqual(navigation.map((entry) => entry.id).toSorted())
  })

  it('gives every entry a unique id and path', () => {
    expect(new Set(navigation.map((entry) => entry.id)).size).toBe(navigation.length)
    expect(new Set(navigation.map((entry) => entry.to)).size).toBe(navigation.length)
  })
})
