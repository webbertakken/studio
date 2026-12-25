import { z } from 'zod'
import { POOL_MOST } from './cueSheet'

/**
 * What a person chose at a moment (docs/specs/010-audition/audition.md, Sounds): the pool the game plays in turn, and
 * the sounds made from one in hand. A sound is known by its file, so the choice holds while its moment moves.
 */

/** The shortest and the longest a take is stretched to, in times its own length. */
export const STRETCH = { least: 0.5, most: 2 } as const

/** The places a moment's first sounds stand at; a take from this place on was made from another. */
export const THIRTY = 30

/** A file by its bytes: its SHA-256 and its extension. */
export const FILE_NAME = /^[0-9a-f]{64}\.[a-z0-9]{1,16}$/

const id = z.string().regex(/^[A-Za-z0-9.-]{1,96}$/, 'must be the id of a sound')
const fileName = z.string().regex(FILE_NAME, 'must be a file by its hash')

/** A take as it was made, or bent. */
const bentSound = z.strictObject({
  id,
  take: fileName,
  /** What its pad says: "Knot on wood, higher". */
  name: z.string().trim().min(1).max(96),
  semitones: z.number().min(-12).max(12).default(0),
  /** How many times as long as its take it lasts. */
  stretch: z.number().min(STRETCH.least).max(STRETCH.most).default(1),
})

const pooledSound = bentSound.extend({
  /** How loud beside the others: 1 is as loud as they are. */
  gain: z.number().min(0).max(4).default(1),
})

/** The three ways to more: bent a little, the same words made again, other words. */
export const WAYS = ['bend', 'again', 'words'] as const
export type Way = (typeof WAYS)[number]

/** Ten sounds that were made from one: which, and how. Rows from before that was kept say only its name and the way. */
export const soundRow = z.strictObject({
  id,
  way: z.enum(WAYS),
  /** The name of the sound it was made from. */
  from: bentSound.shape.name,
  /** That sound itself, bent as it was in hand. */
  source: bentSound.pick({ take: true, semitones: true, stretch: true }).optional(),
  /** How far from it the ten were asked to lie, 0 to 1; the same words made again have no distance. */
  far: z.number().min(0).max(1).optional(),
  /** When it was asked for, in milliseconds since 1970. */
  at: z.number().int().min(0).optional(),
})

/** A sound that was made from another, with the row of ten it stands in. */
const madeSound = bentSound.extend({ row: soundRow })

const soundChoice = z.strictObject({
  pool: z.array(pooledSound),
  more: z.array(madeSound),
  settled: z.boolean(),
})

const isApart = (sounds: readonly { readonly id: string }[]): boolean =>
  new Set(sounds.map((one) => one.id)).size === sounds.length

/** What a person may save: a pool that two joined moments left too large is thinned out first. */
const saved = soundChoice
  .refine(({ pool }) => pool.length <= POOL_MOST, `a moment holds at most ${POOL_MOST} sounds`)
  .refine(({ pool, more }) => isApart(pool) && isApart(more), 'a sound stands in it once')
  .refine(({ pool, settled }) => !settled || pool.length > 0, 'a settled moment has a sound')

export type BentSound = z.infer<typeof bentSound>
export type SoundRow = z.infer<typeof soundRow>
export type MadeSound = z.infer<typeof madeSound>
export type PooledSound = z.infer<typeof pooledSound>
export type SoundChoice = z.infer<typeof soundChoice>

const NONE: SoundChoice = { pool: [], more: [], settled: false }

export const SoundChoice = { none: NONE, stored: soundChoice, saved } as const
