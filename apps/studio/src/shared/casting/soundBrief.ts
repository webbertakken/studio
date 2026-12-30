import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import type { CueSheet, Moment } from '../audition/cueSheet'
import { SoundPrompt } from '../audition/soundPrompt'
import { JudgeLimits } from '../types/audioJudge'

/**
 * What the sounds of one moment are for, in words (docs/specs/010-audition/castings.md, The brief): made from the
 * sheet and from what a person said since, and kept with its casting as it was. A sheet that is pushed meanwhile
 * changes nothing of it.
 */

const names = z.array(z.string())

export const soundBrief = z.object({
  game: z.string(),
  about: z.string(),
  /** How the whole game should sound. */
  sound: z.string(),
  moment: z.object({ name: z.string(), when: z.string(), alt: z.string().nullable() }),
  heard: z.string().nullable(),
  hint: z.string().nullable(),
  /** "8 times a night, 14 at most". */
  often: z.string().nullable(),
  /** What is heard close to it, and must be told apart from it by ear. */
  family: names,
  cue: z.object({
    seconds: z.number(),
    strikesWithin: z.number().optional(),
    loop: z.boolean(),
  }),
  /** What was asked since, the game's before the moment's, the newest last. */
  wishes: names,
  /** The names of what is in the pool. */
  liked: names,
  refused: z.array(z.object({ name: z.string(), why: z.string() })),
  /** The idea the first ones begin at. */
  from: z.object({ name: z.string(), prompt: z.string() }).nullable(),
})
export type SoundBrief = z.infer<typeof soundBrief>

/** What a person said since the sheet was written. */
export type Since = Pick<SoundBrief, 'wishes' | 'liked' | 'refused' | 'from'>

const NOTHING_SINCE: Since = { wishes: [], liked: [], refused: [], from: null }

const oftenOf = ({ sound }: Moment): string | null => {
  if (sound?.plays === undefined) return null
  const { usual, most, per } = sound.plays
  return `${usual} times a ${per}${most === undefined ? '' : `, ${most} at most`}`
}

/** The brief of a moment with a sound; null for one without. */
const of = (sheet: CueSheet, moment: Moment, since: Partial<Since> = {}): SoundBrief | null => {
  const { sound } = moment
  if (sound === undefined) return null
  const { seconds, strikesWithin, loop, family } = sound
  return {
    game: sheet.name,
    about: sheet.about,
    sound: sheet.sound,
    moment: { name: moment.name, when: moment.when, alt: moment.picture?.alt ?? null },
    heard: sound.heard ?? null,
    hint: sound.hint ?? null,
    often: oftenOf(moment),
    family:
      family === undefined
        ? []
        : sheet.moments.flatMap((one) =>
            one.id !== moment.id && one.sound?.family === family ? [one.name] : [],
          ),
    cue: { seconds, loop, ...(strikesWithin === undefined ? {} : { strikesWithin }) },
    ...NOTHING_SINCE,
    ...since,
  }
}

const lasts = ({ cue }: SoundBrief): string =>
  cue.loop
    ? `It is held and comes round every ${cue.seconds} seconds.`
    : `It lasts ${cue.seconds} seconds at most and strikes at once.`

const list = (before: string, items: readonly string[]): readonly string[] =>
  items.length === 0 ? [] : [`${before}: ${items.join('; ')}.`]

/** The longest the sheet's own words may be of each kind, so that the wishes always fit behind them. */
const PART_MOST = 600
const part = (words: string): string => words.slice(0, PART_MOST)

const ofSheet = (brief: SoundBrief): readonly string[] => [
  `The game: ${brief.game}. ${part(brief.about)}`,
  `How it should sound: ${part(brief.sound)}`,
  `The moment: ${brief.moment.name}. ${part(brief.moment.when)}.${brief.moment.alt === null ? '' : ` On the screen: ${part(brief.moment.alt)}.`}`,
  lasts(brief),
  ...(brief.often === null ? [] : [`It is heard ${brief.often}.`]),
  ...(brief.heard === null ? [] : [`What should be heard: ${part(brief.heard)}`]),
  ...(brief.hint === null ? [] : [`What is known already: ${part(brief.hint)}`]),
  ...list('It must be told apart by ear from', brief.family.slice(0, 12)),
]

/** So much of a hearing's brief is kept for what a person said since, however long the sheet is. */
const SINCE_MOST = 1_600

const ofPerson = (brief: SoundBrief): string => {
  const said = [
    ...list('He likes', brief.liked.slice(-12)),
    ...list(
      'He does not like',
      brief.refused.slice(-12).map(({ name, why }) => `${name} (${why})`),
    ),
    ...(brief.wishes.length === 0
      ? []
      : ['What he asked since. It goes before all of the above, and the last goes first:']),
    ...brief.wishes.map((wish) => `- ${wish}`),
  ].join('\n')
  return said.slice(-SINCE_MOST)
}

/** The brief as a judge and a writer read it. */
const words = (brief: SoundBrief): string => {
  const since = ofPerson(brief)
  const room = JudgeLimits.brief - since.length - 1
  return `${ofSheet(brief).join('\n').slice(0, room)}\n${since}`.trimEnd()
}

/** The idea the first ones begin at, as a writer is told. */
const beginsAt = ({ from }: SoundBrief): SoundIdea | null =>
  from === null ? null : { name: from.name, prompt: SoundPrompt.bare(from.prompt) }

export const SoundBrief = { of, words, beginsAt } as const
