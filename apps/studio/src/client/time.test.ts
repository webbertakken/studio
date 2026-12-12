// Rules: information-architecture.md (States): times read as words.
import { describe, expect, it } from 'vitest'
import { ago, instantOf } from './time'

const now = new Date('2026-12-12T12:00:00Z')

describe('ago', () => {
  it('reads recent instants as words', () => {
    expect(ago('2026-12-12T11:59:30Z', now)).toBe('just now')
    expect(ago('2026-12-12T11:56:00Z', now)).toBe('4 min ago')
    expect(ago('2026-12-12 09:00:00', now)).toBe('3 h ago')
    expect(ago('2026-12-11T08:00:00Z', now)).toBe('yesterday')
    expect(ago('2026-12-01T08:00:00Z', now)).toBe('1 Dec')
  })

  it('reads SQLite timestamps as UTC', () => {
    expect(instantOf('2026-12-12 09:00:00').toISOString()).toBe('2026-12-12T09:00:00.000Z')
  })

  it('never shows a broken time', () => {
    expect(ago('not a time', now)).toBe('some time ago')
  })
})
