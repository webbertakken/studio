import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { SoundNames } from '../audition/soundNames'
import type { JudgeSubject } from '../types/audioJudge'
import { SoundLimits } from '../types/sound'
import { CASTING_PLANS } from './castingPlan'

/**
 * What a casting is at (docs/specs/010-audition/castings.md, Sounds): its questions, and its passes with the ideas of
 * each, how far their takes are and which jobs are out. It is all a step needs to go on, and is kept in one row.
 */

export const CASTING_STATES = ['writing', 'making', 'hearing', 'done', 'stopped', 'failed'] as const
export type CastingState = (typeof CASTING_STATES)[number]

/** So many times a take or a hearing may fail before the casting gives it up. */
export const FAILURES_MOST = 3

const question = z.object({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) })

const castIdea = z.object({
  /** Its pass and its letter: "1a". */
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  /** The idea it was rewritten from. */
  from: z.string().nullable(),
  /** The song it is, when that lay at its place before the casting: nobody makes it. */
  file: z.string().nullable().default(null),
})
export type CastIdea = z.infer<typeof castIdea>

const castPass = z.object({
  ideas: z.array(castIdea),
  tries: z.number(),
  /** How many of its takes were ordered, in the order of `takesOf`. */
  ordered: z.number(),
  /** The takes whose jobs are out. */
  making: z.array(z.string()),
  ready: z.number(),
  /** The gate turned these away. */
  gated: z.number(),
  lost: z.number(),
  /** The hearing that is out: its job, and how often one of this pass has failed. */
  hearing: z.object({ job: z.string(), failures: z.number() }).nullable(),
  isHeard: z.boolean(),
})
export type CastPass = z.infer<typeof castPass>

/** A song that lies at a place, as a casting that begins with it knows it. */
const filedSong = z.object({
  file: z.string(),
  name: z.string(),
  prompt: z.string(),
  seconds: z.number(),
})
export type FiledSong = z.infer<typeof filedSong>

const heardIdea = z.object({
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  keep: z.array(z.string()).readonly(),
  repair: z.array(z.string()).readonly(),
  notes: z.array(z.string()).readonly(),
})

export const castingWork = z.object({
  /** The songs it begins with, which are heard before any is made; none for a casting that begins with ideas. */
  filed: z.array(filedSong).readonly().default([]),
  questions: z.array(question),
  captions: z.array(z.string()),
  passes: z.array(castPass),
  /** The ideas that go on, until the writer has written them anew. */
  goOn: z.array(heardIdea).readonly(),
  /** Those of them that were written anew, while the others still wait. */
  written: z
    .array(z.object({ name: z.string(), prompt: z.string(), from: z.string() }))
    .readonly()
    .default([]),
  judge: z.string().nullable(),
  /** How often in a row the writer answered what does not read. */
  unread: z.number(),
})
export type CastingWork = z.infer<typeof castingWork>

const NOTHING_YET: CastingWork = {
  filed: [],
  questions: [],
  captions: [],
  passes: [],
  goOn: [],
  written: [],
  judge: null,
  unread: 0,
}

export type OrderedTake = {
  /** Its idea and its try: "1a-3". */
  readonly id: string
  readonly name: string
  readonly prompt: string
  readonly seed: number
}

/** A letter for every idea of a pass; one that begins with filed songs has as many as a hearing holds. */
const LETTERS = 'abcdefghijklmnopqrstuvwx'

/** The next pass of a casting of `subject`, with what the writer wrote for it. */
const begin = (
  work: CastingWork,
  subject: JudgeSubject,
  ideas: readonly (SoundIdea & { readonly from: string | null })[],
): CastingWork => {
  const number = work.passes.length + 1
  const pass: CastPass = {
    ideas: ideas.map((one, index) => ({
      id: `${number}${LETTERS.charAt(index)}`,
      ...one,
      file: null,
    })),
    tries: CASTING_PLANS[subject].tries[number - 1] ?? 1,
    ordered: 0,
    making: [],
    ready: 0,
    gated: 0,
    lost: 0,
    hearing: null,
    isHeard: false,
  }
  return { ...work, passes: [...work.passes, pass], goOn: [], written: [], unread: 0 }
}

/** The first pass of a casting that begins with filed songs: each is an idea with one try, and lies there already. */
const beginFiled = (work: CastingWork): CastingWork => {
  const ideas = work.filed.map(({ file, name, prompt }, index) => ({
    id: `1${LETTERS.charAt(index)}`,
    name,
    prompt,
    from: null,
    file,
  }))
  const pass: CastPass = {
    ideas,
    tries: 1,
    ordered: ideas.length,
    making: [],
    ready: ideas.length,
    gated: 0,
    lost: 0,
    hearing: null,
    isHeard: false,
  }
  return { ...work, passes: [pass], unread: 0 }
}

/** The files that lay at the place before the casting: it may put them in order, and never takes them away. */
const filedOf = ({ filed }: CastingWork): ReadonlySet<string> =>
  new Set(filed.map(({ file }) => file))

/** The pass a casting is at, changed. */
const inPass = (work: CastingWork, change: Partial<CastPass>): CastingWork => ({
  ...work,
  passes: work.passes.map((one, index) =>
    index === work.passes.length - 1 ? { ...one, ...change } : one,
  ),
})

/** The same number for the same words: a step that is taken again orders the same sound. */
const seedOf = (words: string): number => {
  let hash = 2_166_136_261
  for (const letter of words) hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 16_777_619)
  return (hash >>> 0) % SoundLimits.maxSeed
}

/** The first idea a rewritten one goes back to: its tries begin from the same noise, so that only the words changed. */
const rootOf = (work: CastingWork, idea: CastIdea): string => {
  const before = work.passes.flatMap(({ ideas }) => ideas).find(({ id }) => id === idea.from)
  return before === undefined ? idea.id : rootOf(work, before)
}

const takeOf = (work: CastingWork, casting: string, id: string): OrderedTake | null => {
  const [ideaId, nth] = id.split('-')
  const idea = work.passes.flatMap(({ ideas }) => ideas).find((one) => one.id === ideaId)
  if (idea === undefined || nth === undefined) return null
  return {
    id,
    name: nth === '1' ? idea.name : SoundNames.nthTry(idea.name, Number(nth)),
    prompt: idea.prompt,
    seed: seedOf(`${casting} ${rootOf(work, idea)} ${nth}`),
  }
}

/** The takes of a pass in the order they are made: the first try of every idea, then the second of each. */
const takesOf = ({ ideas, tries }: CastPass): readonly string[] =>
  Array.from({ length: tries }, (_, nth) => ideas.map(({ id }) => `${id}-${nth + 1}`)).flat()

/** So many rows of songs have a key of their own: every song that is good enough stands in order. */
const FILED_SHORTLIST = 20

/** How many its shortlist holds. */
const shortlistOf = ({ filed }: CastingWork, subject: JudgeSubject): number =>
  filed.length > 0 ? FILED_SHORTLIST : CASTING_PLANS[subject].shortlist

const passOf = (work: CastingWork): CastPass | null => work.passes.at(-1) ?? null

export const CastingWork = {
  none: NOTHING_YET,
  begin,
  beginFiled,
  filedOf,
  inPass,
  takeOf,
  takesOf,
  passOf,
  shortlistOf,
} as const
