import { z } from 'zod'
import { SheetFields } from '../audition/cueSheet'
import { type CastingResult, castingResult } from './castingVerdict'
import { CASTING_STATES, type CastingState, CastingWork } from './castingWork'

/** What the routes of castings take and answer (docs/specs/010-audition/castings.md, The API and the command). */

const idea = z.strictObject({
  name: z.string().trim().min(1).max(64),
  prompt: z.string().trim().min(1).max(1200),
})

/** Castings for one moment or many; `from` is the sound in hand, whose idea they begin at. */
export const askedCastings = z.strictObject({
  moments: z.array(SheetFields.id).min(1).max(200),
  from: idea.optional(),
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
  /** How many sounds were made so far. */
  made: z.number(),
  /** How many were good enough; null while nobody has judged them. */
  good: z.number().nullable(),
  shortlist: z.array(listed),
  /** Wishes that stand ready to press, made from the judge's own notes. */
  suggests: z.array(z.string()),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
})
export type CastingLine = z.infer<typeof castingLine>
export const castingLines = z.object({
  items: z.array(castingLine),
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
  readonly state: CastingState
  readonly work: CastingWork
  readonly result: CastingResult
  readonly why: string | null
}

const count = (many: number, one: string): string => `${many} ${one}${many === 1 ? '' : 's'}`

/** What a casting does, in words. */
const says = ({ state, work, result, why }: Standing): string => {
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
        ? `${count(result.shortlist.length, 'sound')}, judged by nobody`
        : `${count(result.shortlist.length, 'sound')} of ${result.good} that were good enough`
    default:
      return why ?? state
  }
}

/** How long a sound, a hearing and the writer take, in seconds, as far as the studio has seen. */
const SECONDS = { sound: 6, hearing: 45, writing: 8 } as const
/** The sounds of the second pass, which a casting that is in its first still has before it. */
const SECOND_PASS = 24

/** About how long it still takes; null once it is over. A third pass is not counted, as most have none. */
const secondsLeft = ({ state, work }: Standing): number | null => {
  const pass = CastingWork.passOf(work)
  const all = pass === null ? 48 : CastingWork.takesOf(pass).length
  const come = pass === null ? 0 : pass.ready + pass.gated + pass.lost
  const heard = SECONDS.hearing
  const second = SECONDS.writing + SECOND_PASS * SECONDS.sound + heard
  const after = work.passes.length < 2 ? second : 0
  if (state === 'writing')
    return work.goOn.length > 0
      ? work.passes.length < 2
        ? second
        : SECONDS.writing + 16 * SECONDS.sound + heard
      : SECONDS.writing + 48 * SECONDS.sound + heard + second
  if (state === 'making') return (all - come) * SECONDS.sound + heard + after
  return state === 'hearing' ? heard + after : null
}

export const CastingWords = { says, secondsLeft } as const
