import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import type { CueSheet, Moment } from '../audition/cueSheet'
import { SoundPrompt } from '../audition/soundPrompt'
import { BriefWords, NOTHING_SINCE, type Since, since } from './briefWords'

/**
 * What the sounds of one moment are for, in words (docs/specs/010-audition/castings.md, The brief): made from the
 * sheet and from what a person said since, and kept with its casting as it was. A sheet that is pushed meanwhile
 * changes nothing of it.
 */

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
  family: z.array(z.string()),
  cue: z.object({
    seconds: z.number(),
    strikesWithin: z.number().optional(),
    loop: z.boolean(),
  }),
  ...since.shape,
})
export type SoundBrief = z.infer<typeof soundBrief>

const oftenOf = ({ sound }: Moment): string | null => {
  if (sound?.plays === undefined) return null
  const { usual, most, per } = sound.plays
  return `${usual} times a ${per}${most === undefined ? '' : `, ${most} at most`}`
}

/** The brief of a moment with a sound; null for one without. */
const of = (sheet: CueSheet, moment: Moment, said: Partial<Since> = {}): SoundBrief | null => {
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
    ...said,
  }
}

const lasts = ({ cue }: SoundBrief): string =>
  cue.loop
    ? `It is held: it goes on evenly, the same all along, and comes round every ${cue.seconds} seconds.`
    : `It lasts ${cue.seconds} seconds at most and strikes at once.`

const { part, list } = BriefWords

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

/** The brief as a judge and a writer read it. */
const words = (brief: SoundBrief): string =>
  BriefWords.whole(ofSheet(brief), brief, {
    liked: list(
      'He has kept these, by the names they were given; what comes is as fitting and is none of them',
      brief.liked.slice(-12),
    ),
  })

/** The idea the first ones begin at, as a writer is told. */
const beginsAt = ({ from }: SoundBrief): SoundIdea | null =>
  from === null ? null : { name: from.name, prompt: SoundPrompt.bare(from.prompt) }

/** What is heard after the first thing, when the brief names one after another: "the rope lands". */
const secondPart = ({ heard }: SoundBrief): string | null => {
  const [, second] = /\bthen\s+(.{3,120}?)[.\s]*$/isu.exec(heard ?? '') ?? []
  return second ?? null
}

export const SoundBrief = { of, words, beginsAt, secondPart } as const
