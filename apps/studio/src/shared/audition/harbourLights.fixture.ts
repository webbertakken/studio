import { CueSheet } from './cueSheet'

/** Harbour Lights, a game that does not exist: ferries come in at night, and the player lights their way. */

export const docks = {
  id: 'boat.docks',
  name: 'A boat docks',
  group: 'night',
  when: 'A ferry touches the quay and its rope is thrown',
  picture: { src: 'pictures/docks.webp', alt: 'A small ferry against a wooden quay' },
  sound: { seconds: 0.6, plays: { usual: 8, most: 14, per: 'night' } },
  narration: {
    room: 4,
    lines: [
      { id: 'docks.a', words: { en: 'Home, and dry. Mostly dry.' } },
      { id: 'docks.b', words: { en: 'That one found the quay all by himself!' } },
    ],
  },
}

export const lamp = {
  id: 'lamp.lit',
  name: 'A lamp is lit',
  group: 'night',
  when: 'The player lights a lamp on the pier',
  sound: { seconds: 0.4 },
}

export const storm = {
  id: 'storm',
  name: 'The storm',
  group: 'weather',
  when: 'From the first thunder until the sky is clear',
  music: {
    lasts: { usual: 90, most: 160 },
    after: [{ moment: 'harbour', change: 'crossfade', seconds: 2 }],
  },
}

export const harbour = {
  id: 'harbour',
  name: 'The harbour at night',
  group: 'night',
  when: 'From the first boat until the storm',
  music: { lasts: { usual: 240 }, songs: 3 },
}

export const sheetOf = (change: object = {}) => ({
  cueSheetVersion: 1,
  id: 'harbour-lights',
  name: 'Harbour Lights',
  about: 'Ferries come in at night, and the player lights their way.',
  sound: 'Wood, rope and water; never a siren.',
  groups: [
    { id: 'night', name: 'The night' },
    { id: 'weather', name: 'The weather' },
  ],
  moments: [docks, lamp, harbour, storm],
  ...change,
})

export const readSheet = (change: object = {}): CueSheet => {
  const reading = CueSheet.read(sheetOf(change))
  if (!reading.ok) throw new Error(reading.faults.join('\n'))
  return reading.sheet
}
