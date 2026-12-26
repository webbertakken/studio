import type { CueSheet, Moment, MomentSound } from '../../../shared/audition/cueSheet'

/** What the page says of a moment (docs/specs/010-audition/audition.md, The face). */

const often = ({ plays }: MomentSound): string | null => {
  if (plays === undefined) return null
  const { usual, most, per } = plays
  if (usual < 0.1) return 'hardly ever'
  return most === undefined || most === usual ? `${usual} a ${per}` : `${usual} to ${most} a ${per}`
}

/** How often it is heard, and how long it may last. */
const metaOf = ({ sound }: Moment): string =>
  sound === undefined
    ? ''
    : [often(sound), sound.loop ? 'held' : `${sound.seconds} s at most`]
        .filter((word) => word !== null)
        .join(' · ')

/** How full the pool is, beside how many the game would like. */
const poolOf = (count: number, wish: number): string => {
  const wished = `it would like ${wish}`
  if (count === 0) return wished
  return count < wish ? `${count} of 1 to 8, ${wished}` : `${count} of 1 to 8`
}

const signed = (value: number): string => `${value > 0 ? '+' : '−'}${Math.abs(value)}`

const pitch = (semitones: number): string => (semitones === 0 ? 'as made' : signed(semitones))
const length = (stretch: number): string =>
  stretch === 1 ? 'as made' : `${Math.round(stretch * 100)} %`
const loudness = (decibels: number): string =>
  decibels === 0 ? 'as made' : `${signed(decibels)} dB`

export type MomentGroup = {
  readonly id: string
  readonly name: string
  readonly moments: readonly Moment[]
}

/** The moments with one matter under their headings, in the game's own order; a heading without any is left out. */
const groupsOf = (
  sheet: CueSheet,
  matter: 'sound' | 'narration' | 'music' = 'sound',
): readonly MomentGroup[] =>
  sheet.groups
    .map(({ id, name }) => ({
      id,
      name,
      moments: sheet.moments.filter((one) => one.group === id && one[matter] !== undefined),
    }))
    .filter(({ moments }) => moments.length > 0)

/** A place where a moment is heard in the film of a whole round. */
export type RoundPlace = {
  readonly film: string
  readonly at: number
  readonly where: NonNullable<CueSheet['scenes'][number]['hits'][number]['where']>
}

/** Where a moment is heard in the rounds that were filmed, in the order they show it. */
const placesOf = ({ scenes }: CueSheet, moment: string): readonly RoundPlace[] =>
  scenes.flatMap(({ film, hits }) =>
    hits.flatMap((hit) =>
      film !== undefined && hit.moment === moment && hit.line === undefined && hit.where
        ? [{ film, at: hit.at, where: hit.where }]
        : [],
    ),
  )

export const MomentWords = {
  metaOf,
  poolOf,
  pitch,
  length,
  loudness,
  groupsOf,
  placesOf,
} as const
