import { POOL_MOST } from '../../../shared/audition/cueSheet'
import {
  type BentSound,
  type MadeSound,
  MORE_MOST,
  type PooledSound,
  type SoundChoice,
  STRETCH,
} from '../../../shared/audition/soundChoice'

/**
 * What a press does to the choice of one moment (docs/specs/010-audition/audition.md, Sounds). Every step answers a new
 * choice, so that each can be taken back; one that is refused answers the choice it was given, and says why.
 */

/** A sound as it is in hand: a take, and how it is bent. */
export type HeldSound = Omit<PooledSound, 'id'>

type Step = { readonly choice: SoundChoice; readonly refusal: string | null }

const done = (choice: SoundChoice): Step => ({ choice, refusal: null })

/** A sound's id tells its take and its bend, so the same sound stands in a pool once. */
const idOf = ({ take, semitones, stretch }: Pick<HeldSound, 'take' | 'semitones' | 'stretch'>) =>
  `${take.slice(0, 24)}.${semitones}.${Math.round(stretch * 100)}`

type Bend = Pick<BentSound, 'semitones' | 'stretch'>

const TEN = 10

/** Ten bends that lie round a sound: from hardly (`far` 0) to more than half an octave and half as long again (1). */
const bendsOf = (far: number): readonly Bend[] => {
  const full = 1 + Math.round(6 * far)
  const half = Math.round(full / 2)
  const by = 0.12 + 0.4 * far
  const spread: readonly (readonly [semitones: number, stretch: number])[] = [
    [full, 1],
    [-full, 1],
    [0, 1 - by],
    [0, 1 + by],
    [half, 1 - by],
    [-half, 1 + by],
    [full, 1 + by],
    [-full, 1 - by],
    [half, 1 + by / 2],
    [-half, 1 - by / 2],
  ]
  return spread.map(([semitones, stretch]) => ({
    semitones,
    stretch: Math.max(STRETCH.least, Math.round(stretch * 100) / 100),
  }))
}

/** What was done to a sound, in words; `full` is the most that its row is bent. */
const wordsOf = ({ semitones, stretch }: Bend, full: number): string => {
  const pitch = semitones > 0 ? 'higher' : 'lower'
  return [
    semitones === 0 ? null : Math.abs(semitones) < full ? `bit ${pitch}` : pitch,
    stretch > 1 ? 'longer' : stretch < 1 ? 'shorter' : null,
  ]
    .filter((word) => word !== null)
    .join(', ')
}

const press = (choice: SoundChoice, held: HeldSound): Step => {
  const id = idOf(held)
  if (choice.pool.some((one) => one.id === id)) return done(takeOut(choice, id))
  if (choice.pool.length >= POOL_MOST)
    return { choice, refusal: `A moment holds at most ${POOL_MOST} sounds. Take one out first.` }
  return done({ ...choice, pool: [...choice.pool, { ...held, id }], settled: false })
}

const takeOut = (choice: SoundChoice, id: string): SoundChoice => ({
  ...choice,
  pool: choice.pool.filter((one) => one.id !== id),
  settled: false,
})

/** Settles the moment; with nothing chosen, what is in hand is the choice. */
const settle = (choice: SoundChoice, held: HeldSound | null): SoundChoice => {
  const chosen = choice.pool.length === 0 && held !== null ? press(choice, held).choice : choice
  return chosen.pool.length === 0 ? choice : { ...chosen, settled: true }
}

/** Why no further row fits under the thirty, or null; `underway` are still being made. */
const fullOf = ({ more }: SoundChoice, underway: number): string | null =>
  more.length + underway + TEN > MORE_MOST
    ? 'Thirty more stand here already. Clear a row first.'
    : null

/** Ten more of the sound in hand in a row of their own, bent from hardly (0) to a lot (1). */
const bend = (
  choice: SoundChoice,
  held: HeldSound,
  { far, row, underway }: { readonly far: number; readonly row: string; readonly underway: number },
): Step => {
  const refusal = fullOf(choice, underway)
  if (refusal !== null) return { choice, refusal }
  const { take, name } = held
  const bends = bendsOf(far)
  const full = Math.max(...bends.map(({ semitones }) => semitones))
  const more = bends.map((bent, index) => ({
    ...bent,
    take,
    name: `${name}, ${wordsOf(bent, full)}`,
    id: `${row}.${index}`,
    row: { id: row, way: 'bend' as const, from: name },
  }))
  return done({ ...choice, more: [...choice.more, ...more] })
}

/** The choice with a sound that has just been made; one that stands there already stays as it is. */
const add = (choice: SoundChoice, made: MadeSound): SoundChoice =>
  choice.more.length >= MORE_MOST || choice.more.some((one) => one.id === made.id)
    ? choice
    : { ...choice, more: [...choice.more, made] }

/** Takes a row away; what the pool holds of it stays there. */
const clearRow = (choice: SoundChoice, row: string): SoundChoice => ({
  ...choice,
  more: choice.more.filter((one) => one.row.id !== row),
})

export const MomentChoice = { idOf, press, takeOut, settle, fullOf, bend, add, clearRow } as const
