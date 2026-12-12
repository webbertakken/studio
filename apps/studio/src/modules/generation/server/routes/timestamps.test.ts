/**
 * Regression: every timestamp serialised to the client must be a
 * proper ISO 8601 UTC string (ending in `Z`).  SQLite's
 * `datetime('now')` returns naive `YYYY-MM-DD HH:MM:SS` strings
 * which `new Date(...)` parses as **local time** in the browser,
 * so the dashboard's "X ago" labels render hours off on machines
 * outside UTC.
 *
 * See:
 *  - apps/studio/src/client/modules/graphics/components/PendingWorkersPanel.tsx
 *    (`ageLabel`)
 *  - apps/studio/src/db/graphicsSchema.ts
 *    (column defaults using `datetime('now')`)
 */
import { describe, expect, it } from 'vitest'
import { normaliseTimestamp } from './timestamps'

describe('normaliseTimestamp', () => {
  it('appends Z to a naive SQLite datetime', () => {
    expect(normaliseTimestamp('2026-05-28 01:54:58')).toBe('2026-05-28T01:54:58Z')
  })

  it('appends Z to a naive ISO 8601 datetime missing the T separator', () => {
    expect(normaliseTimestamp('2026-05-28 01:54:58.123')).toBe('2026-05-28T01:54:58.123Z')
  })

  it('leaves already-ISO-8601-UTC strings untouched', () => {
    expect(normaliseTimestamp('2026-05-28T01:54:58Z')).toBe('2026-05-28T01:54:58Z')
    expect(normaliseTimestamp('2026-05-28T01:54:58.123Z')).toBe('2026-05-28T01:54:58.123Z')
  })

  it('leaves explicit-offset timestamps untouched', () => {
    expect(normaliseTimestamp('2026-05-28T01:54:58+02:00')).toBe('2026-05-28T01:54:58+02:00')
    expect(normaliseTimestamp('2026-05-28T01:54:58-05:00')).toBe('2026-05-28T01:54:58-05:00')
  })

  it('returns null for null', () => {
    expect(normaliseTimestamp(null)).toBeNull()
  })

  it('returns the input untouched for non-timestamp strings', () => {
    // Defensive: not our job to validate, just to normalise.
    expect(normaliseTimestamp('')).toBe('')
  })

  it('parses to the same absolute instant before vs. after normalising', () => {
    // The whole point: normaliseTimestamp must preserve the wall-clock
    // moment (UTC).  We pin this by parsing both forms and checking
    // they refer to the same millisecond.
    const naive = '2026-05-28 01:54:58'
    const normalised = normaliseTimestamp(naive)
    expect(new Date(normalised).getTime()).toBe(Date.UTC(2026, 4, 28, 1, 54, 58))
  })
})
