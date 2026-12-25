/**
 * How the same words are made again (docs/specs/010-audition/audition.md, Sounds): begun from the sound in hand, near
 * it at two distances, or from the words alone.
 */

/** From the first place of the slider to the last, 0 to 1; `denoise` says how much of the sound is made anew. */
const PLACES = [
  { far: 0, denoise: 0.1, name: 'Nearly the same' },
  // Farther than this a short sound often comes back as another thing: measured on four sounds, three seeds each.
  { far: 0.5, denoise: 0.2, name: 'A near relative' },
  { far: 1, denoise: null, name: 'New tries of the same words' },
] as const

const STEP = 1 / (PLACES.length - 1)

const placeOf = (far: number): (typeof PLACES)[number] =>
  PLACES[Math.round(far / STEP)] ?? PLACES[0]

export const AnotherTry = { PLACES, STEP, placeOf } as const
