import type { JudgeSubject } from '../types/audioJudge'

/**
 * How many of everything a casting makes (docs/specs/010-audition/castings.md, Sounds; Music). A song takes a machine
 * most of a minute and a sound some seconds, so songs are few.
 */
export type CastingPlan = {
  /** How many ideas the first pass begins with. */
  readonly ideas: number
  /** How many tries each idea of a pass gets, by pass; a casting has no more passes than these. */
  readonly tries: readonly number[]
  /** So many ideas go on by their score, and as many by the questions they meet worst. */
  readonly goOnEach: number
  /** How many the shortlist holds, and how many of those stand in front. */
  readonly shortlist: number
  readonly inFront: number
  /** Whether every pass is made, or only while the shortlist is short and the last one lifted something. */
  readonly isWhole: boolean
  /** How many of its jobs may be in the queue at once, of one casting and of all together. */
  readonly room: { readonly ofOne: number; readonly ofAll: number }
  /** How long a take, a hearing and the writer take, in seconds, as far as the studio has seen. */
  readonly seconds: { readonly take: number; readonly hearing: number; readonly writing: number }
}

export const CASTING_PLANS: Readonly<Record<JudgeSubject, CastingPlan>> = {
  sound: {
    ideas: 8,
    tries: [6, 6, 4],
    goOnEach: 2,
    shortlist: 10,
    inFront: 10,
    isWhole: false,
    room: { ofOne: 6, ofAll: 12 },
    seconds: { take: 6, hearing: 45, writing: 8 },
  },
  music: {
    ideas: 4,
    tries: [3, 2, 2],
    goOnEach: 1,
    shortlist: 8,
    inFront: 5,
    isWhole: true,
    room: { ofOne: 2, ofAll: 4 },
    seconds: { take: 45, hearing: 120, writing: 8 },
  },
}
