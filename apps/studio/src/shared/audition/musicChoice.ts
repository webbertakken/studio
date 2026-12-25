import { z } from 'zod'
import { FILE_NAME } from './soundChoice'

/**
 * What a person chose at a place with music (docs/specs/010-audition/audition.md, Music): the songs the game plays there
 * in turn, in that order. A song is known by its file, so the choice holds while its place moves.
 */

export const SONGS_MOST = 40

const songs = z
  .array(z.string().regex(FILE_NAME, 'must be a file by its hash'))
  .max(SONGS_MOST)
  .refine((pool) => new Set(pool).size === pool.length, 'a song stands in it once')

/** As it lies in the studio. */
const stored = z.strictObject({ pool: songs, settled: z.boolean() })
const saved = stored.refine(
  (choice) => !choice.settled || choice.pool.length > 0,
  'a settled place has a song',
)

export type MusicChoice = z.infer<typeof stored>

const NOTHING: MusicChoice = { pool: [], settled: false }

/** Puts a song in behind the others, or takes it out; either way the place is open again. */
const turn = ({ pool }: MusicChoice, file: string): MusicChoice => ({
  pool: pool.includes(file) ? pool.filter((one) => one !== file) : [...pool, file],
  settled: false,
})

/** A place without a song cannot be settled. */
const settle = (choice: MusicChoice): MusicChoice => ({
  ...choice,
  settled: choice.pool.length > 0,
})

export const Music = { NOTHING, stored, saved, turn, settle } as const
