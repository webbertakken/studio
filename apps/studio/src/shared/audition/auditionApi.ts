import { z } from 'zod'
import type { CueSheet } from './cueSheet'
import { FILE_NAME, type SoundChoice } from './soundChoice'

/** What Audition's routes take and answer (docs/specs/010-audition/audition.md, The push; Who may open a game). */

/** What a person was given: to listen, or to choose as well. */
export const MAY = ['listens', 'chooses'] as const
export type May = (typeof MAY)[number]
/** What a person may do with a game: what they were given, or everything, as the owner. */
export type Standing = May | 'owns'

/** A sheet's files by their paths, each named by its bytes. */
export const sheetFiles = z.record(z.string().max(200), z.string().regex(FILE_NAME))
export type SheetFiles = z.infer<typeof sheetFiles>

/** A push as a game sends it: the sheet is read by its own schema, which names every fault. */
export const pushed = z.strictObject({ sheet: z.unknown(), files: sheetFiles })

/** What a push would change, in words, and the files the studio does not have. */
export type PushLook = { readonly says: readonly string[]; readonly missing: readonly string[] }
export type PushDone = { readonly says: readonly string[] }

/** A sound that was made for a moment, as its maker files it. */
export const newTake = z.strictObject({
  moment: z.string().min(1).max(64),
  place: z.number().int().min(0).max(999),
  name: z.string().trim().min(1).max(64),
  prompt: z.string().trim().min(1).max(1200),
  model: z.string().trim().min(1).max(128),
  seed: z.number().int().min(0).nullable(),
})
export type NewTake = z.infer<typeof newTake>

export type Take = Omit<NewTake, 'moment'> & { readonly file: string }

export type GameLine = {
  readonly id: string
  readonly name: string
  readonly may: Standing
  /** When its sheet last came in, or null before the first. */
  readonly pushedAt: string | null
}

export type ChosenSound = SoundChoice & { readonly revision: number }

/** A game as its page shows it: its sheet, where its files are, and what was made and chosen by moment. */
export type OpenGame = {
  readonly game: GameLine
  readonly sheet: CueSheet | null
  readonly files: SheetFiles
  readonly takes: Readonly<Record<string, readonly Take[]>>
  readonly sounds: Readonly<Record<string, ChosenSound>>
}

export type GamePerson = { readonly id: string; readonly name: string; readonly may: May }

/** A settled moment as its game takes it back. */
export type SettledSound = {
  readonly moment: string
  readonly settledAt: string
  readonly pool: readonly (SoundChoice['pool'][number] &
    Pick<Take, 'prompt' | 'model' | 'seed'> & { readonly licence: string | null })[]
}
export type Pulled = { readonly sounds: readonly SettledSound[] }

/** The folder every game's files lie in; the public download serves nothing of it. */
export const AUDITION_FOLDER = 'audition'
export const GAME_KEY_PREFIX = 'sgk_'
