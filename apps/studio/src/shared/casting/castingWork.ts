import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { SoundNames } from '../audition/soundNames'
import { SoundLimits } from '../types/sound'

/**
 * What a casting is at (docs/specs/010-audition/castings.md, Sounds): its questions, and its passes with the ideas of
 * each, how far their takes are and which jobs are out. It is all a step needs to go on, and is kept in one row.
 */

export const CASTING_STATES = ['writing', 'making', 'hearing', 'done', 'stopped', 'failed'] as const
export type CastingState = (typeof CASTING_STATES)[number]

/** How many of its jobs may be in the queue at once, of one casting and of all together. */
export const ROOM = { ofOne: 6, ofAll: 12 } as const

/** So many times a sound or a hearing may fail before the casting gives it up. */
export const FAILURES_MOST = 3

/** How many tries each idea of a pass gets: the first pass, the second, and one that only fills up. */
const TRIES = [6, 6, 4] as const
export const PASSES_MOST = TRIES.length

const question = z.object({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) })

const castIdea = z.object({
  /** Its pass and its letter: "1a". */
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  /** The idea it was rewritten from. */
  from: z.string().nullable(),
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

const heardIdea = z.object({
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  keep: z.array(z.string()).readonly(),
  repair: z.array(z.string()).readonly(),
  notes: z.array(z.string()).readonly(),
})

export const castingWork = z.object({
  questions: z.array(question),
  captions: z.array(z.string()),
  passes: z.array(castPass),
  /** The ideas that go on, until the writer has written them anew. */
  goOn: z.array(heardIdea).readonly(),
  /** What the judge answered of silence, by question. */
  silence: z.record(z.string(), z.number()),
  judge: z.string().nullable(),
  /** How often in a row the writer answered what does not read. */
  unread: z.number(),
})
export type CastingWork = z.infer<typeof castingWork>

const NOTHING_YET: CastingWork = {
  questions: [],
  captions: [],
  passes: [],
  goOn: [],
  silence: {},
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

const LETTERS = 'abcdefgh'

/** The next pass, with what the writer wrote for it. */
const begin = (
  work: CastingWork,
  ideas: readonly (SoundIdea & { readonly from: string | null })[],
): CastingWork => {
  const number = work.passes.length + 1
  const pass: CastPass = {
    ideas: ideas.map((one, index) => ({ id: `${number}${LETTERS.charAt(index)}`, ...one })),
    tries: TRIES[number - 1] ?? 1,
    ordered: 0,
    making: [],
    ready: 0,
    gated: 0,
    lost: 0,
    hearing: null,
    isHeard: false,
  }
  return { ...work, passes: [...work.passes, pass], goOn: [], unread: 0 }
}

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

const passOf = (work: CastingWork): CastPass | null => work.passes.at(-1) ?? null

export const CastingWork = { none: NOTHING_YET, begin, inPass, takeOf, takesOf, passOf } as const
