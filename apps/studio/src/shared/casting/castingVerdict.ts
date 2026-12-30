import { z } from 'zod'
import { SongPrompt } from '../audition/songPrompt'
import { SoundPrompt } from '../audition/soundPrompt'
import { Differing } from '../listening/differing'
import type { JudgeWeights } from '../listening/judgeWeights'
import type { Taste } from '../listening/taste'
import { type Weighed, type WeighedTake, Weighing } from '../listening/weighing'
import type { HeardTake, JudgeSubject } from '../types/audioJudge'
import { CASTING_PLANS } from './castingPlan'
import type { CastIdea, CastingWork } from './castingWork'
import type { HeardIdea } from './castingWriter'

/**
 * What a casting makes of what was heard (docs/specs/010-audition/castings.md): the shortlist, why every other take
 * is left out, and which ideas go on. Pure, so that the same takes always give the same shortlist.
 */

/** A take that passed the gate; `heard` is null until a judge heard it. */
export type StandingTake = {
  readonly id: string
  readonly idea: string
  readonly file: string
  readonly heard: Omit<HeardTake, 'id'> | null
}

/** A question as a page words it: "a dry knock", or "no voice". */
const listenedFor = z.object({ ask: z.string(), wants: z.enum(['yes', 'no']) })

const listed = z.object({
  take: z.string(),
  file: z.string(),
  /** 1 for the best; null when nobody judged it. */
  rank: z.number().nullable(),
  fit: z.number().nullable(),
  /** The questions it meets best, and the one it meets worst. */
  best: z.array(listenedFor),
  worst: listenedFor.nullable(),
  /** The judge's notes: what it heard, and one thing to change. */
  heard: z.string().nullable(),
  change: z.string().nullable(),
})
export type Listed = z.infer<typeof listed>

export const castingResult = z.object({
  shortlist: z.array(listed),
  /** Why each other take is not on it, by take. */
  left: z.record(z.string(), z.string()),
  /** How many were good enough; null when nobody judged them. */
  good: z.number().nullable(),
  /** Wishes that stand ready to press, from the judge's own notes. */
  suggests: z.array(z.string()).default([]),
})
export type CastingResult = z.infer<typeof castingResult>

const NOTHING_YET: CastingResult = { shortlist: [], left: {}, good: null, suggests: [] }

/** Nobody judged them: the first ones in the order they were made, each file once. */
const unjudged = (
  subject: JudgeSubject,
  takes: readonly StandingTake[],
  before: CastingResult,
): CastingResult => {
  if (before.good !== null) {
    const left = takes.filter(({ heard }) => heard === null)
    return {
      ...before,
      left: { ...before.left, ...Object.fromEntries(left.map(({ id }) => [id, UNJUDGED])) },
    }
  }
  const apart = [...new Map(takes.toReversed().map((one) => [one.file, one])).values()].toReversed()
  const first = new Set(apart.slice(0, CASTING_PLANS[subject].shortlist))
  return {
    shortlist: [...first].map(({ id, file }) => ({
      take: id,
      file,
      rank: null,
      fit: null,
      best: [],
      worst: null,
      heard: null,
      change: null,
    })),
    left: Object.fromEntries(
      takes.filter((one) => !first.has(one)).map(({ id }) => [id, UNJUDGED]),
    ),
    good: null,
    suggests: [],
  }
}

const UNJUDGED = 'nobody judged it'
const POORLY_MADE = 'it sounds poorly made'
const REFUSED = 'it was turned down'

const SUGGESTED_MOST = 4

/** What the judge would change most often, the best takes first: his own words, so that nothing comes from thin air. */
const suggested = (notes: readonly string[]): string[] =>
  [
    ...Map.groupBy(notes, (note) =>
      note
        .toLowerCase()
        .replaceAll(/[^\p{L}\d ]/gu, '')
        .trim(),
    ),
  ]
    .filter(([words]) => words !== '')
    .toSorted(([, one], [, other]) => other.length - one.length)
    .slice(0, SUGGESTED_MOST)
    .flatMap(([, [first]]) => first ?? [])

type Heard = {
  readonly subject: JudgeSubject
  readonly work: CastingWork
  readonly takes: readonly StandingTake[]
  readonly weights: JudgeWeights
  /** The files a person put in the pool: they stay. */
  readonly pooled: ReadonlySet<string>
  /** The files he turned down since. */
  readonly refused?: ReadonlySet<string> | undefined
  readonly taste?: Taste | undefined
}

const heardOf = (takes: readonly StandingTake[]) =>
  takes.flatMap(({ heard, ...take }) => (heard === null ? [] : [{ ...take, heard }]))

const weigh = ({ work, takes, weights, taste }: Heard): Weighed =>
  Weighing.weigh(
    {
      silence: work.silence,
      takes: heardOf(takes).map(({ id, heard }) => ({ id, ...heard })),
    },
    { questions: work.questions, weights, ...(taste === undefined ? {} : { taste }) },
  )

/** A question in one line, for the writer and for why a take is left out. */
const inWords = ({ ask, wants }: z.infer<typeof listenedFor>): string =>
  wants === 'yes' ? ask : `${ask} (it must not be)`

const isGood = (take: WeighedTake): boolean => take.isGoodEnough && !take.isPoor

/** The shortlist of everything heard so far, or null when the judge's answers tell nothing. */
const judged = (
  heard: Heard,
): { readonly result: CastingResult; readonly weighed: Weighed } | null => {
  const weighed = weigh(heard)
  if (weighed.counted.length === 0) return null
  const { work, takes, weights, pooled, refused, subject } = heard
  const most = CASTING_PLANS[subject].shortlist
  const standing = new Map(heardOf(takes).map((one) => [one.id, one]))
  const contenders = weighed.takes.flatMap((take) => {
    const stands = standing.get(take.id)
    return stands === undefined
      ? []
      : [{ ...take, idea: stands.idea, ...stands.heard, file: stands.file }]
  })
  const held = contenders.filter(({ file }) => pooled.has(file)).slice(0, most)
  const isRefused = ({ file }: { readonly file: string }) =>
    refused?.has(file) === true && !pooled.has(file)
  const good = contenders.filter((take) => isGood(take) && !isRefused(take))
  const { chosen, left } = Differing.choose(good, {
    most,
    tooAlike: weights.tooAlike,
    held,
  })
  const askOf = (id: string | null) => {
    const question = work.questions.find((one) => one.id === id)
    return question === undefined ? null : { ask: question.ask, wants: question.wants }
  }
  const isIn = new Set(chosen)
  const whyLeft = (take: (typeof contenders)[number]): string => {
    if (isRefused(take)) return REFUSED
    if (take.isPoor) return POORLY_MADE
    const worst = Object.entries(take.met).toSorted(([, one], [, other]) => one - other)[0]?.[0]
    const missed = askOf(worst ?? null)
    return (
      left.get(take.id) ??
      `not good enough${missed === null ? '' : `, least of all at: ${inWords(missed)}`}`
    )
  }
  return {
    weighed,
    result: {
      shortlist: contenders
        .filter(({ id }) => isIn.has(id))
        .map((take) => {
          const { best, worst } = Weighing.reasonsOf(take)
          return {
            take: take.id,
            file: take.file,
            rank: take.rank,
            fit: Math.round(take.fit * 1000) / 1000,
            best: best.flatMap((id) => askOf(id) ?? []),
            worst: askOf(worst),
            heard: take.heard,
            change: take.change,
          }
        }),
      left: Object.fromEntries<string>([
        ...takes
          .filter(({ heard: said }) => said === null)
          .map(({ id }): [string, string] => [id, UNJUDGED]),
        ...contenders
          .filter(({ id }) => !isIn.has(id))
          .map((take): [string, string] => [take.id, whyLeft(take)]),
      ]),
      good: good.length,
      suggests: suggested(contenders.flatMap(({ change }) => change ?? [])),
    },
  }
}

const mean = (numbers: readonly number[]): number =>
  numbers.reduce((sum, one) => sum + one, 0) / Math.max(1, numbers.length)

/** The takes of one idea that were heard, together. */
type WeighedIdea = {
  readonly idea: CastIdea
  readonly takes: readonly WeighedTake[]
  readonly score: number
  readonly weakest: number
}

/** The words of an idea without what only the model that makes it is told. */
const BARE = { sound: SoundPrompt.bare, music: SongPrompt.bare } as const

/** The ideas that are written anew: the best ones, and the best by their weakest questions, none of them twice. */
const goingOn = (
  { subject, work, takes, weights }: Heard,
  weighed: Weighed,
): readonly HeardIdea[] => {
  const ideas = work.passes.flatMap((pass) => pass.ideas)
  const wereWritten = new Set(ideas.map(({ from }) => from))
  const ideaOf = new Map(takes.map(({ id, idea }) => [id, idea]))
  const byIdea = Map.groupBy(weighed.takes, ({ id }) => ideaOf.get(id))
  const open = ideas.flatMap((idea): readonly WeighedIdea[] => {
    const own = byIdea.get(idea.id)
    return own === undefined || wereWritten.has(idea.id)
      ? []
      : [
          {
            idea,
            takes: own,
            score: mean(own.map((one) => one.score)),
            weakest: mean(own.map((one) => one.weakest)),
          },
        ]
  })
  const each = CASTING_PLANS[subject].goOnEach
  const best = open.toSorted((one, other) => other.score - one.score).slice(0, each)
  const byWeakest = open
    .filter((one) => !best.includes(one))
    .toSorted((one, other) => other.weakest - one.weakest)
    .slice(0, each)
  const said = new Map(heardOf(takes).map(({ id, heard }) => [id, heard.change]))
  return [...best, ...byWeakest].map(({ idea, takes: own }) => {
    const met = work.questions
      .filter(({ id }) => weighed.counted.includes(id))
      .map((one) => ({ ...one, mean: mean(own.map((take) => take.met[one.id] ?? 0)) }))
    return {
      id: idea.id,
      name: idea.name,
      prompt: BARE[subject](idea.prompt),
      keep: met.filter((one) => one.mean >= weights.goodEnough).map(inWords),
      repair: met.filter((one) => one.mean < weights.goodEnough).map(inWords),
      notes: [...new Set(own.flatMap(({ id }) => said.get(id) ?? []))].slice(0, 3),
    }
  })
}

/** Whether the last pass brought a better best take than all before it, or a longer shortlist. */
const hasLifted = (
  { work, takes, weights }: Heard,
  weighed: Weighed,
  counts: { readonly now: number; readonly before: number },
): boolean => {
  const last = new Set(work.passes.at(-1)?.ideas.map(({ id }) => id))
  const ideaOf = new Map(takes.map(({ id, idea }) => [id, idea]))
  const bestOf = (isLast: boolean) =>
    Math.max(
      0,
      ...weighed.takes
        .filter(({ id }) => last.has(ideaOf.get(id) ?? '') === isLast)
        .map(({ score }) => score),
    )
  return counts.now > counts.before || bestOf(true) >= bestOf(false) + weights.wobble
}

export type Verdict = {
  readonly result: CastingResult
  /** The ideas to write anew for the next pass; none when this one was the last. */
  readonly goOn: readonly HeardIdea[]
}

/** What comes of the last hearing; null when the judge told nothing, whatever it answered. */
const afterHearing = (heard: Heard, before: CastingResult): Verdict | null => {
  const verdict = judged(heard)
  if (verdict === null) return null
  const { result, weighed } = verdict
  const { tries, shortlist, isWhole } = CASTING_PLANS[heard.subject]
  const pass = heard.work.passes.length
  const counts = { now: result.shortlist.length, before: before.shortlist.length }
  const isOver =
    pass >= tries.length ||
    (!isWhole && pass > 1 && (counts.now >= shortlist || !hasLifted(heard, weighed, counts)))
  return { result, goOn: isOver ? [] : goingOn(heard, weighed) }
}

export const CastingVerdict = { none: NOTHING_YET, afterHearing, unjudged } as const
