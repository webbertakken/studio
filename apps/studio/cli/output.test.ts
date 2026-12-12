import { describe, expect, it } from 'vitest'
import { shortId, table, when } from './output'

describe('output', () => {
  it('prints ids as eight characters and times in UTC', () => {
    expect(shortId('3f2a9c1e-1111-2222-3333-444455556666')).toBe('3f2a9c1e')
    expect(when('2026-10-04T14:02:59.123Z')).toBe('2026-10-04 14:02')
    expect(when(null)).toBe('-')
  })

  it('aligns columns without padding the last', () => {
    expect(
      table([
        ['a', 'live', 'Goat'],
        ['bbb', 'testing', 'Cafe'],
      ]),
    ).toEqual(['a    live     Goat', 'bbb  testing  Cafe'])
  })
})
