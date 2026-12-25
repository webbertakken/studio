import { POOL_MOST } from '../../../shared/audition/cueSheet'
import {
  type BentSound,
  type MadeSound,
  type PooledSound,
  type SoundChoice,
  type SoundRow,
  STRETCH,
} from '../../../shared/audition/soundChoice'
import { SoundNames } from '../../../shared/audition/soundNames'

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

/** The most a sound is bent up or down, in semitones. */
const PITCH_MOST = 12

const between = (least: number, value: number, most: number): number =>
  Math.min(most, Math.max(least, value))

const hundredths = (value: number): number => Math.round(value * 100) / 100

/**
 * Ten bends that lie round a sound as it is bent already: from hardly (`far` 0) to more than half an octave and half as
 * long again (1). Near the end of what can be bent they lie round the nearest place that has room for all ten.
 */
const bendsOf = (from: Bend, far: number): readonly Bend[] => {
  const full = 1 + Math.round(6 * far)
  const half = Math.round(full / 2)
  const by = Math.min(0.5, 0.12 + 0.4 * far)
  const middle: Bend = {
    semitones: between(full - PITCH_MOST, from.semitones, PITCH_MOST - full),
    stretch: between(STRETCH.least / (1 - by), from.stretch, STRETCH.most / (1 + by)),
  }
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
  const at = (semitones: number, times: number): Bend => ({
    semitones: middle.semitones + semitones,
    stretch: between(STRETCH.least, hundredths(middle.stretch * times), STRETCH.most),
  })
  return spread.map(([semitones, times]) => {
    const bend = at(semitones, times)
    const isItself = bend.semitones === from.semitones && bend.stretch === hundredths(from.stretch)
    return isItself ? at(0, 1) : bend
  })
}

/** What was done to `from`, in words; `full` is the most that its row is bent. */
const wordsOf = (from: Bend, bend: Bend, full: number): string => {
  const semitones = bend.semitones - from.semitones
  const pitch = semitones > 0 ? 'higher' : 'lower'
  const stretch = bend.stretch - hundredths(from.stretch)
  return [
    semitones === 0 ? null : Math.abs(semitones) < full ? `bit ${pitch}` : pitch,
    stretch > 0 ? 'longer' : stretch < 0 ? 'shorter' : null,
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

/** The choice with ten more of the sound a row was asked from, each bent on from there. */
const bend = (choice: SoundChoice, row: SoundRow, takeName: string): SoundChoice => {
  const { source, far = 0 } = row
  if (source === undefined) return choice
  const bends = bendsOf(source, far)
  const full = Math.max(...bends.map(({ semitones }) => Math.abs(semitones - source.semitones)))
  const more = bends.map((bent, index) => ({
    ...bent,
    take: source.take,
    name: SoundNames.bent(takeName, wordsOf(source, bent, full)),
    id: `${row.id}.${index}`,
    row,
  }))
  return { ...choice, more: [...choice.more, ...more] }
}

/** The choice with a sound that has just been made; one that stands there already stays as it is. */
const add = (choice: SoundChoice, made: MadeSound): SoundChoice =>
  choice.more.some((one) => one.id === made.id)
    ? choice
    : { ...choice, more: [...choice.more, made] }

/** Takes a row away; what the pool holds of it stays there. */
const clearRow = (choice: SoundChoice, row: string): SoundChoice => ({
  ...choice,
  more: choice.more.filter((one) => one.row.id !== row),
})

export const MomentChoice = { idOf, press, takeOut, settle, bend, add, clearRow } as const
