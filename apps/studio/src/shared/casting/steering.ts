import { z } from 'zod'
import { SheetFields } from '../audition/cueSheet'
import { FILE_NAME } from '../audition/soundChoice'
import { castingSubject } from './castingApi'

/** What a person says about sounds and songs in his own words (docs/specs/010-audition/castings.md, Steering). */

/** A wish: "drier, less metal", for one moment or for the whole game. */
export const askedWish = z.strictObject({
  words: z.string().trim().min(2).max(300),
  /** null for the whole game. */
  moment: SheetFields.id.nullable().default(null),
  /** Of the sounds or of the songs: "less metal" for every sound says nothing of the music. */
  subject: castingSubject.default('sound'),
})

export const wish = z.object({
  id: z.string(),
  words: z.string(),
  moment: z.string().nullable(),
  subject: castingSubject,
  madeAt: z.string(),
})
export type Wish = z.infer<typeof wish>
export const wishes = z.object({ items: z.array(wish), nextCursor: z.string().nullable() })

/** Why he turned a sound or a song down, each one press; the words are what the writer is told. */
export const REFUSED_FOR = {
  wrong: 'the wrong thing',
  ugly: 'ugly',
  tiring: 'tiring',
  alike: 'too like another',
} as const
export type RefusedFor = keyof typeof REFUSED_FOR
export const refusedFor = z.enum(['wrong', 'ugly', 'tiring', 'alike'])

export const askedRefusal = z.strictObject({ why: refusedFor.nullable().default(null) })

export const refusal = z.object({
  moment: z.string(),
  subject: castingSubject,
  file: z.string().regex(FILE_NAME),
  name: z.string(),
  why: refusedFor.nullable(),
})
export type Refusal = z.infer<typeof refusal>
export const refusals = z.object({ items: z.array(refusal), nextCursor: z.string().nullable() })

const idea = z.strictObject({
  name: z.string().trim().min(1).max(90),
  prompt: z.string().trim().min(1).max(6000),
})

/** The words of a sound or a song, to be changed by a wish. */
export const askedWords = z.strictObject({ from: idea, wish: askedWish.shape.words })
export const changedWords = idea
