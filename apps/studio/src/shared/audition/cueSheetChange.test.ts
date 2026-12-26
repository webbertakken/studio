import { describe, expect, it } from 'vitest'
import { CueSheetChange } from './cueSheetChange'
import { docks, harbour, lamp, readSheet, storm } from './harbourLights.fixture'

const after = (change: object, before: object = {}) =>
  CueSheetChange.between(readSheet(before), readSheet(change))

describe('CueSheetChange', () => {
  it('says nothing of a sheet that was pushed again as it was', () => {
    expect(CueSheetChange.isNothing(after({}))).toBe(true)
  })

  it('tells what changed about the game itself', () => {
    const change = after({
      about: 'Ferries come in, and it rains.',
      scenes: [{ id: 'evening', name: 'An evening', seconds: 10, hits: [] }],
    })
    expect(change.game).toEqual(['about', 'scenes'])
    expect(CueSheetChange.isNothing(change)).toBe(false)
  })

  it('tells of a moment that the game can play by now', () => {
    const waits = { ...lamp, waits: 'the lamps of a later version' }
    const { moments } = after({}, { moments: [docks, waits, harbour, storm] })
    expect(moments.changed).toEqual([{ id: 'lamp.lit', what: ['waits'] }])
  })

  it('tells a renamed moment from one that is gone and one that is new', () => {
    const renamed = { ...lamp, id: 'lantern.lit', was: ['lamp.lit'], name: 'A lantern is lit' }
    const { moments } = after({ moments: [docks, renamed, harbour, storm] })
    expect(moments).toMatchObject({
      renamed: [{ from: 'lamp.lit', to: 'lantern.lit' }],
      changed: [{ id: 'lantern.lit', what: ['name'] }],
      fresh: [],
      gone: [],
    })
  })

  it('knows a former name that was pushed long ago as history', () => {
    const renamed = { ...lamp, id: 'lantern.lit', was: ['lamp.lit'] }
    const moments = [docks, renamed, harbour, storm]
    expect(CueSheetChange.isNothing(after({ moments }, { moments }))).toBe(true)
  })

  it('tells of a moment that was split in two, and of two that became one', () => {
    const small = { ...lamp, id: 'lamp.small', was: ['lamp.lit'] }
    const large = { ...lamp, id: 'lamp.large', was: ['lamp.lit'] }
    const split = after({ moments: [docks, small, large, harbour, storm] })
    expect(split.moments).toMatchObject({
      split: [{ from: 'lamp.lit', into: ['lamp.small', 'lamp.large'] }],
      renamed: [],
      gone: [],
    })
    const joined = after(
      { moments: [{ ...lamp, was: ['lamp.small', 'lamp.large'] }] },
      { moments: [small, large] },
    )
    expect(joined.moments).toMatchObject({
      joined: [{ from: ['lamp.small', 'lamp.large'], into: 'lamp.lit' }],
      gone: [],
    })
  })

  it('names all that goes with a whole kind of night: its moments and their lines', () => {
    const { moments, lines } = after({ moments: [lamp, harbour, storm] })
    expect(moments.gone).toEqual(['boat.docks'])
    expect(lines.gone).toEqual(['docks.a', 'docks.b'])
  })

  it('tells a language that was added, and the lines that have it', () => {
    const [first, second] = docks.narration.lines
    const lines = [{ ...first, words: { en: first!.words.en, nl: 'Thuis, en droog.' } }, second]
    const moments = [{ ...docks, narration: { ...docks.narration, lines } }, lamp, harbour, storm]
    const change = after({ moments, languages: ['en', 'nl'] })
    expect(change.languages).toEqual({ fresh: ['nl'], gone: [] })
    expect(change.lines.changed).toEqual([{ id: 'docks.a', languages: ['nl'] }])
    expect(change.moments.changed).toEqual([])
  })

  it('tells what of a moment changed, and that it moved', () => {
    const moved = { ...lamp, group: 'weather', sound: { seconds: 0.2 } }
    const change = after({ moments: [docks, harbour, storm, moved] })
    expect(change.moments.changed).toEqual([{ id: 'lamp.lit', what: ['group', 'sound'] }])
    expect(change.isReordered).toBe(true)
  })
})
