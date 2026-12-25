import { z } from 'zod'
import { CueSheet } from './cueSheet'
import { Script, type StandingLine } from './scriptChoice'
import { FILE_NAME, SoundChoice } from './soundChoice'

/** What Audition's routes take and answer (docs/specs/010-audition/audition.md, The push; Who may open a game). */

/** What a person was given: to listen, or to choose as well. */
export const MAY = ['listens', 'chooses'] as const
export type May = (typeof MAY)[number]
/** What a person may do with a game: what they were given, or everything, as the owner. */
export type Standing = May | 'owns'
const standing = z.enum([...MAY, 'owns'])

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

const take = newTake.omit({ moment: true }).extend({ file: z.string().regex(FILE_NAME) })
export type Take = z.infer<typeof take>

/** What a sound is asked for with: what its pad says, and the words of a sound library's label. */
const soundIdea = newTake.pick({ name: true, prompt: true })
export type SoundIdea = z.infer<typeof soundIdea>

/** Ten other ideas for a moment, from close to a sound (`far` 0) to far from it (1). */
export const askedIdeas = z.strictObject({
  from: soundIdea.strict(),
  far: z.number().min(0).max(1),
})
export type AskedIdeas = z.infer<typeof askedIdeas>
export const tenIdeas = z.object({ ideas: z.array(soundIdea) })

export const gameLine = z.object({
  id: z.string(),
  name: z.string(),
  may: standing,
  /** When its sheet last came in, or null before the first. */
  pushedAt: z.string().nullable(),
})
export type GameLine = z.infer<typeof gameLine>

/** A game that was just added, and its key: shown once, as only its hash is kept. */
export const addedGame = z.object({ game: gameLine, key: z.string() })
export const newKey = z.object({ key: z.string() })

const chosenSound = SoundChoice.stored.extend({ revision: z.number() })
export type ChosenSound = z.infer<typeof chosenSound>
const chosenScript = Script.stored.extend({ revision: z.number() })
/** What was done with the narrator's lines of a moment. */
export type ChosenScript = z.infer<typeof chosenScript>
export const keptChoice = z.object({ revision: z.number() })

/** A game as its page shows it: its sheet, where its files are, and what was made and chosen by moment. */
export const openGame = z.object({
  game: gameLine,
  sheet: CueSheet.shape.nullable(),
  files: sheetFiles,
  takes: z.record(z.string(), z.array(take)),
  sounds: z.record(z.string(), chosenSound),
  scripts: z.record(z.string(), chosenScript),
})
export type OpenGame = z.infer<typeof openGame>

export const gamePerson = z.object({ id: z.string(), name: z.string(), may: z.enum(MAY) })
export type GamePerson = z.infer<typeof gamePerson>

/** A settled moment as its game takes it back. */
export type SettledSound = {
  readonly moment: string
  readonly settledAt: string
  readonly pool: readonly (SoundChoice['pool'][number] &
    Pick<Take, 'prompt' | 'model' | 'seed'> & { readonly licence: string | null })[]
}
/** The lines of a settled moment, whole: what it is to say from now on, in every language. */
export type SettledScript = {
  readonly moment: string
  readonly settledAt: string
  readonly lines: readonly Pick<StandingLine, 'id' | 'words' | 'written' | 'isAdded' | 'isOut'>[]
}
export type Pulled = {
  /** The loudness every sound is handed out at, times its own gain: K-weighted dB over its loudest tenth of a second. */
  readonly heardDb: number
  readonly sounds: readonly SettledSound[]
  readonly scripts: readonly SettledScript[]
}

/** The folder every game's files lie in; the public download serves nothing of it. */
export const AUDITION_FOLDER = 'audition'
export const GAME_KEY_PREFIX = 'sgk_'
