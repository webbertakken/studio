import { describe, expect, it } from 'vitest'
import { CueSheet } from './cueSheet'
import { docks, lamp, readSheet, sheetOf, storm } from './harbourLights.fixture'

const faultsOf = (change: object) => {
  const reading = CueSheet.read(sheetOf(change))
  return reading.ok ? [] : reading.faults
}

const sceneWith = (...hits: readonly object[]) => ({
  scenes: [{ id: 'evening', name: 'An evening', seconds: 10, hits }],
})

describe('CueSheet', () => {
  it('reads a sound, lines and music, and fills in what a game left out', () => {
    expect(readSheet()).toMatchObject({
      languages: ['en'],
      moments: [
        { id: 'boat.docks', sound: { loop: false, pool: 1 }, narration: { says: 'one' } },
        { id: 'lamp.lit' },
        { id: 'harbour', music: { loop: true, songs: 3, after: [] } },
        { id: 'storm' },
      ],
    })
  })

  it('reads a new game that has names and no pictures yet', () => {
    const moments = [{ ...lamp, sound: {} }]
    expect(readSheet({ moments }).moments).toEqual([
      { ...lamp, sound: { seconds: 1, loop: false, pool: 1 } },
    ])
  })

  it('reads the whole pool that a moment plays today, each sound as the game bends it', () => {
    const now = [{ src: 'now/a.mp3' }, { src: 'now/b.mp3', gain: 0.4, semitones: 5, stretch: 0.8 }]
    expect(readSheet({ moments: [{ ...lamp, sound: { now } }] }).moments[0]?.sound?.now).toEqual([
      { src: 'now/a.mp3', gain: 1, semitones: 0, stretch: 1 },
      now[1],
    ])
    const crowd = Array.from({ length: 9 }, (_, index) => ({ src: `now/${index}.mp3` }))
    expect(faultsOf({ moments: [{ ...lamp, sound: { now: crowd } }] })).toHaveLength(1)
  })

  it('reads a moment that the game cannot play yet, and what should be heard there', () => {
    const horn = {
      ...lamp,
      waits: 'the fog of a later version',
      sound: { heard: 'a low horn, far off, that sinks', level: -18 },
    }
    expect(readSheet({ moments: [horn] }).moments[0]).toMatchObject(horn)
  })

  it('stands a heading under another, one deep', () => {
    const groups = [
      { id: 'night', name: 'The night' },
      { id: 'weather', name: 'The weather', under: 'night' },
    ]
    expect(readSheet({ groups }).groups).toEqual(groups)
    const deep = [...groups, { id: 'rain', name: 'Rain', under: 'weather' }]
    expect(faultsOf({ groups: deep })).toEqual([
      'groups.2.under: weather stands under another itself',
    ])
    expect(faultsOf({ groups: [groups[0], { ...groups[1], under: 'dawn' }] })).toEqual([
      'groups.1.under: no group dawn',
    ])
  })

  it('names every fault at once, by its place', () => {
    const moments = [{ ...docks, sound: { seconds: 0 }, when: '' }]
    expect(faultsOf({ moments, about: '' })).toEqual([
      expect.stringMatching(/^about: /),
      expect.stringMatching(/^moments\.0\.when: /),
      expect.stringMatching(/^moments\.0\.sound\.seconds: /),
    ])
  })

  it('refuses a field it does not know, by name', () => {
    expect(faultsOf({ moments: [{ ...lamp, rarity: 'epic' }] })).toEqual([
      expect.stringContaining('rarity'),
    ])
  })

  it('refuses a moment where nothing is heard', () => {
    expect(faultsOf({ moments: [{ ...lamp, sound: undefined }] })).toEqual([
      'moments.0: needs a sound, narration or music',
    ])
  })

  it('refuses two moments or two lines of one id, for what is chosen hangs on it', () => {
    const twin = { ...docks, id: 'boat.leaves' }
    expect(faultsOf({ moments: [docks, twin] })).toEqual([
      'lines: ids must be unique (docks.a, docks.b)',
    ])
    expect(faultsOf({ moments: [lamp, lamp] })).toEqual(['moments: ids must be unique (lamp.lit)'])
  })

  it('refuses a former name that still stands on the sheet', () => {
    expect(faultsOf({ moments: [docks, { ...lamp, was: ['boat.docks'] }] })).toEqual([
      'moments: lamp.lit was boat.docks, which still stands',
    ])
  })

  it('refuses a group, a voice, a language and a moment that are nowhere on it', () => {
    const lost = {
      ...docks,
      group: 'dawn',
      narration: { voice: 'pilot', lines: [{ id: 'a', words: { nl: 'Thuis.' } }] },
    }
    expect(faultsOf({ moments: [lost, storm] })).toEqual([
      'moments.0.group: no group dawn',
      'moments.0.narration.voice: no voice pilot',
      'moments.0.narration.lines.0.words: no language nl',
      'moments.1.music.after: no moment harbour',
    ])
  })

  it('refuses a place outside the picture', () => {
    const scene = sceneWith({ at: 1, moment: 'lamp.lit', where: { x: 1.2, y: 0.5 } })
    expect(faultsOf(scene)).toEqual([expect.stringMatching(/^scenes\.0\.hits\.0\.where\.x: /)])
  })

  it('refuses a scene that asks for what the sheet does not have, or after it is over', () => {
    const scene = sceneWith(
      { at: 1, moment: 'boat.docks', line: 'docks.a' },
      { at: 2, moment: 'boat.sinks' },
      { at: 3, moment: 'boat.docks', line: 'docks.z' },
      { at: 11, moment: 'lamp.lit' },
    )
    expect(faultsOf(scene)).toEqual([
      'scenes.0.hits.1.moment: no moment boat.sinks',
      'scenes.0.hits.2.line: no line docks.z',
      'scenes.0.hits.3.at: after the scene ends',
    ])
  })

  it('says until when a held sound is heard in a scene', () => {
    const held = { at: 2, until: 8, moment: 'lamp.lit' }
    expect(readSheet(sceneWith(held)).scenes[0]?.hits[0]).toMatchObject(held)
    const scene = sceneWith({ ...held, until: 11 }, { ...held, until: 1 })
    expect(faultsOf(scene)).toEqual([
      'scenes.0.hits.0.until: after the scene ends',
      'scenes.0.hits.1.until: before it begins',
    ])
  })

  it.each(['/etc/passwd', '../secrets.png', 'https://elsewhere.example/a.png', 'C:\\a.png'])(
    'refuses a file outside the sheet: %s',
    (src) => {
      expect(faultsOf({ moments: [{ ...lamp, picture: { src, alt: 'A lamp' } }] })).toHaveLength(1)
    },
  )

  it('lists every file it names, once', () => {
    const picture = { src: 'lamp.webp', alt: 'A lamp', film: 'lamp.mp4' }
    const lines = [{ id: 'a', words: { en: 'Light!' }, now: { en: 'now/a.mp3' } }]
    const song = { src: 'now/storm.mp3', title: 'Storm' }
    const sheet = readSheet({
      moments: [
        { ...lamp, picture, sound: { now: [{ src: 'now/lamp.mp3' }] }, narration: { lines } },
        { ...docks, picture, sound: { now: [{ src: 'now/lamp.mp3' }] } },
        { ...storm, music: { lasts: { usual: 90 }, now: [song] } },
      ],
    })
    expect(CueSheet.files(sheet)).toEqual([
      'lamp.webp',
      'lamp.mp4',
      'now/lamp.mp3',
      'now/a.mp3',
      'now/storm.mp3',
    ])
  })
})
