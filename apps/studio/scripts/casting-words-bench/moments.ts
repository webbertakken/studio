/** Invented moments of Harbour Lights, a game that does not exist, each hard for a writer in another way. */
import { CueSheet } from '../../src/shared/audition/cueSheet'
import type { Since } from '../../src/shared/casting/briefWords'

const moments = [
  {
    id: 'boat.docks',
    name: 'A boat docks',
    group: 'night',
    when: 'A ferry touches the quay and its rope is thrown',
    sound: {
      seconds: 0.6,
      heard: 'a soft knock of wood, then the rope lands',
      plays: { usual: 8, most: 14, per: 'night' },
      hint: 'An iron clank was turned down: too cold',
    },
  },
  {
    // Nothing in the world makes this sound: the writer has to find a thing that could.
    id: 'lamp.bought',
    name: 'A lamp is bought',
    group: 'night',
    when: 'The player presses a button and pays twenty coins for a new lamp on the pier',
    sound: { seconds: 0.4, plays: { usual: 30, per: 'night' } },
  },
  {
    id: 'ferry.engine',
    name: 'A ferry waits with its engine on',
    group: 'night',
    when: 'A ferry lies still at the quay while people board',
    sound: { seconds: 6, loop: true, heard: 'an old small diesel, idling low under everything' },
  },
  {
    id: 'whale.rises',
    name: 'The whale rises',
    group: 'weather',
    when: 'Once a night a whale comes up beside the pier, breathes out, and looks at the player',
    sound: {
      seconds: 3,
      heard: 'something huge and gentle, very close',
      plays: { usual: 1, per: 'night' },
    },
  },
  {
    id: 'harbour',
    name: 'The harbour at night',
    group: 'night',
    when: 'From the first boat until the storm',
    music: {
      lasts: { usual: 240 },
      songs: 3,
      theme: 'A small harbour at night: rain on tin roofs, lamplight, an old brass band asleep',
      setting: 'Boats come in every half a minute, and a narrator speaks over it',
    },
  },
]

const reading = CueSheet.read({
  cueSheetVersion: 1,
  id: 'harbour-lights',
  name: 'Harbour Lights',
  about:
    'Ferries come in at night, and the player lights their way with lamps along a wooden pier.',
  sound: 'Wood, rope and water, close by and dry. Never a siren, never a cartoon.',
  groups: [
    { id: 'night', name: 'The night' },
    { id: 'weather', name: 'The weather' },
  ],
  moments,
})
if (!reading.ok) throw new Error(reading.faults.join('\n'))

export const BENCH_SHEET = reading.sheet

/** The moment of `boat.docks+held`: what a person kept, turned down and asked since goes with its brief. */
export const HELD: Partial<Since> = {
  liked: ['Oak knuckle', 'Rope on planks'],
  refused: [
    { name: 'Chain on cleat', why: 'ugly' },
    { name: 'Crate drop', why: 'tiring' },
  ],
  wishes: ['softer, as if the wood is wet'],
}
