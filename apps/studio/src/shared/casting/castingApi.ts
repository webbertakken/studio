import { z } from 'zod'
import { SheetFields } from '../audition/cueSheet'
import { JUDGE_SUBJECTS, type JudgeSubject, type MeasuredTake } from '../types/audioJudge'
import { CASTING_PLANS } from './castingPlan'
import { type CastingResult, castingResult } from './castingVerdict'
import { CASTING_STATES, type CastingState, CastingWork } from './castingWork'

/** What the routes of castings take and answer (docs/specs/010-audition/castings.md, The API and the command). */

/** Whether a casting, a wish or a refusal is of the sounds of a moment, or of the songs of a place. */
export const castingSubject = z.enum(JUDGE_SUBJECTS)

const idea = z.strictObject({
  name: z.string().trim().min(1).max(90),
  prompt: z.string().trim().min(1).max(6000),
})

/** Castings for one moment or many; `from` is the sound or the song in hand, whose idea they begin at. */
export const askedCastings = z.strictObject({
  subject: castingSubject.default('sound'),
  moments: z.array(SheetFields.id).min(1).max(200),
  from: idea.optional(),
  /** Begins with the songs that lie there: they are heard and put in order before any is made. */
  filed: z.boolean().default(false),
  /** Ends a casting that runs there and begins anew; without it that one goes on. */
  anew: z.boolean().default(false),
})

export const begunCastings = z.object({
  begun: z.array(z.object({ id: z.string(), moment: z.string() })),
  /** The moments that were left as they are: a casting runs there. */
  running: z.array(z.string()),
})
export type BegunCastings = z.infer<typeof begunCastings>

const listed = castingResult.shape.shortlist.element.extend({
  name: z.string(),
  prompt: z.string(),
  /** The idea it was made from. */
  idea: z.string(),
})

/** A casting as a page that looks at it each second shows it. */
export const castingLine = z.object({
  id: z.string(),
  moment: z.string(),
  subject: castingSubject,
  state: z.enum(CASTING_STATES),
  /** What it does, in words. */
  says: z.string(),
  /** What it waits for, in words; null while it is at work, or over. */
  waits: z.string().nullable(),
  /** Why it ended as it did, when that needs saying. */
  why: z.string().nullable(),
  /** The wishes it was cast with, the newest last. */
  wishes: z.array(z.string()),
  /** About how long still; null when it waits, or is over. */
  secondsLeft: z.number().nullable(),
  /** How many sounds or songs were made so far. */
  made: z.number(),
  /** How many were good enough; null while nobody has judged them. */
  good: z.number().nullable(),
  /** The best first. */
  shortlist: z.array(listed),
  /** So many of the shortlist stand in front; the others stand behind one press. */
  inFront: z.number(),
  /** Wishes that stand ready to press, made from the judge's own notes. */
  suggests: z.array(z.string()),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
})
export type CastingLine = z.infer<typeof castingLine>
/** Whether the studio has a judge for a subject: without one a casting ends after its first pass, judged by nobody. */
const castingJudges = z.object({ sound: z.boolean(), music: z.boolean() })
export type CastingJudges = z.infer<typeof castingJudges>
export const castingLines = z.object({
  items: z.array(castingLine),
  judges: castingJudges,
  nextCursor: z.string().nullable(),
})

const castTake = z.object({
  id: z.string(),
  idea: z.string(),
  /** null when it was lost, or the gate turned it away. */
  file: z.string().nullable(),
  seconds: z.number().nullable(),
  isListed: z.boolean(),
  /** Why it is not on the shortlist; null when it is, and while nothing is decided. */
  left: z.string().nullable(),
  /** The probability of yes, by question; null when nobody heard it. */
  answers: z.record(z.string(), z.number()).nullable(),
  heard: z.string().nullable(),
  change: z.string().nullable(),
  /** What a page needs to play and draw a song; null for a sound, and for a song nobody measured. */
  song: z
    .object({
      /** In LUFS, over the whole. */
      level: z.number(),
      about: z.string().nullable(),
      shape: z.array(z.number()).nullable(),
    })
    .nullable(),
})
export type CastTake = z.infer<typeof castTake>

/** All of a casting: what it was made for, its passes, and every take with what became of it. */
export const wholeCasting = castingLine.extend({
  brief: z.string(),
  questions: z.array(z.object({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) })),
  judge: z.string().nullable(),
  passes: z.array(
    z.object({
      ideas: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          prompt: z.string(),
          from: z.string().nullable(),
        }),
      ),
      ready: z.number(),
      gated: z.number(),
      lost: z.number(),
    }),
  ),
  takes: z.array(castTake),
})
export type WholeCasting = z.infer<typeof wholeCasting>

const NTH = ['First', 'Second', 'Third'] as const

type Standing = {
  readonly subject: JudgeSubject
  readonly state: CastingState
  readonly work: CastingWork
  readonly result: CastingResult
  readonly why: string | null
}

const count = (many: number, one: string): string => `${many} ${one}${many === 1 ? '' : 's'}`

/** What a casting does, in words. */
const says = ({ subject, state, work, result, why }: Standing): string => {
  const one = subject === 'sound' ? 'sound' : 'song'
  const pass = CastingWork.passOf(work)
  const nth = NTH[work.passes.length - 1] ?? 'Last'
  switch (state) {
    case 'writing':
      if (work.goOn.length > 0) return `Writing ${count(work.goOn.length, 'idea')} anew`
      return work.questions.length === 0 ? 'Writing what to listen for' : 'Writing ideas'
    case 'making': {
      const all = pass === null ? 0 : CastingWork.takesOf(pass).length
      const come = pass === null ? 0 : pass.ready + pass.gated + pass.lost
      return `${nth} pass: ${come} of ${all} made`
    }
    case 'hearing':
      return `${nth} pass: listening to ${pass?.ready ?? 0}`
    case 'done':
      return result.good === null
        ? `${count(result.shortlist.length, one)}, judged by nobody`
        : `${count(result.shortlist.length, one)} of ${result.good} that were good enough`
    default:
      return why ?? state
  }
}

/** So many passes a casting usually has: a third of sounds only fills up, and most have none. */
const USUAL_PASSES = { sound: 2, music: 3 } as const

/** About how long it still takes; null once it is over. */
const secondsLeft = ({ subject, state, work }: Standing): number | null => {
  const { ideas, tries, goOnEach, seconds } = CASTING_PLANS[subject]
  const pass = CastingWork.passOf(work)
  /** All of a pass, by its number from 0. */
  const whole = (nth: number): number => {
    const made = nth === 0 && work.filed.length > 0 ? 0 : tries[nth]
    const takes = (nth === 0 ? ideas : 2 * goOnEach) * (made ?? 0)
    return seconds.writing + takes * seconds.take + seconds.hearing
  }
  const from = (first: number): number =>
    Array.from({ length: Math.max(0, USUAL_PASSES[subject] - first) }, (_, nth) =>
      whole(first + nth),
    ).reduce((sum, one) => sum + one, 0)
  const begun = work.passes.length
  if (state === 'writing') return whole(begun) + from(begun + 1)
  if (state === 'hearing') return seconds.hearing + from(begun)
  if (state !== 'making' || pass === null) return null
  const open = CastingWork.takesOf(pass).length - pass.ready - pass.gated - pass.lost
  return open * seconds.take + seconds.hearing + from(begun)
}

/** What a musician would say of a song by its measures: "112 beats a minute · E minor"; null when neither is clear. */
const about = (measured: MeasuredTake | null): string | null => {
  const { bpm = null, key = null } = measured?.music ?? {}
  const parts = [
    ...(bpm === null ? [] : [`${Math.round(bpm)} beats a minute`]),
    ...(key === null ? [] : [key]),
  ]
  return parts.length === 0 ? null : parts.join(' · ')
}

export const CastingWords = { says, secondsLeft, about } as const
