import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import type { CueSheet, Moment, MomentMusic } from '../audition/cueSheet'
import { SongPrompt } from '../audition/songPrompt'
import { BriefWords, NOTHING_SINCE, type Since, since } from './briefWords'

/**
 * What the songs of one place are for, in words (docs/specs/010-audition/castings.md, The brief), made from the sheet
 * and from what a person said since, and kept with its casting as it was.
 */

export const musicBrief = z.object({
  game: z.string(),
  about: z.string(),
  /** How the whole game should sound. */
  sound: z.string(),
  place: z.object({ name: z.string(), when: z.string(), alt: z.string().nullable() }),
  theme: z.string().nullable(),
  setting: z.string().nullable(),
  hint: z.string().nullable(),
  /** How long a player hears it on end, in seconds. */
  lasts: z.number(),
  /** The names of the places whose music goes over into it. */
  after: z.array(z.string()),
  cue: z.object({ seconds: z.number(), loop: z.boolean() }),
  ...since.shape,
})
export type MusicBrief = z.infer<typeof musicBrief>

/** From one minute on a loop does not tire at once; three minutes are heard in half the time of six. */
const LOOP = { least: 60, most: 180 } as const
/** Songs come out a little longer than asked, and a judge hears no more than 290 seconds. */
const ONCE = { least: 10, most: 280 } as const

/** How long a song of a place is asked for: what loops comes round, and what does not has to last. */
const askedSeconds = ({ lasts, loop }: Pick<MomentMusic, 'lasts' | 'loop'>): number => {
  const { least, most } = loop ? LOOP : ONCE
  const wanted = loop ? lasts.usual : (lasts.most ?? lasts.usual)
  return Math.round(Math.min(most, Math.max(least, wanted)))
}

/** The brief of a place with music; null for one without. */
const of = (sheet: CueSheet, moment: Moment, said: Partial<Since> = {}): MusicBrief | null => {
  const { music } = moment
  if (music === undefined) return null
  return {
    game: sheet.name,
    about: sheet.about,
    sound: sheet.sound,
    place: { name: moment.name, when: moment.when, alt: moment.picture?.alt ?? null },
    theme: music.theme ?? null,
    setting: music.setting ?? null,
    hint: music.hint ?? null,
    lasts: music.lasts.usual,
    after: music.after.flatMap(
      ({ moment: before }) => sheet.moments.find(({ id }) => id === before)?.name ?? [],
    ),
    cue: { seconds: askedSeconds(music), loop: music.loop },
    ...NOTHING_SINCE,
    ...said,
  }
}

const { part, list } = BriefWords

const minutesOf = (seconds: number): string =>
  seconds < 100 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`

const ofSheet = (brief: MusicBrief): readonly string[] => [
  `The game: ${brief.game}. ${part(brief.about)}`,
  `How it should sound: ${part(brief.sound)}`,
  `The place: ${brief.place.name}. ${part(brief.place.when)}.${brief.place.alt === null ? '' : ` On the screen: ${part(brief.place.alt)}.`}`,
  ...(brief.theme === null ? [] : [`The theme: ${part(brief.theme)}`]),
  ...(brief.setting === null ? [] : [`What goes on while it plays: ${part(brief.setting)}`]),
  'It is background music: an atmosphere behind the game, never a tune that asks for attention.',
  `A player hears it for ${minutesOf(brief.lasts)} on end${brief.cue.loop ? ', and it comes round again and again' : ''}.`,
  ...list('It follows the music of', brief.after),
  ...(brief.hint === null ? [] : [`What is known already: ${part(brief.hint)}`]),
]

/** The brief as a judge and a writer read it. */
const words = (brief: MusicBrief): string =>
  BriefWords.whole(ofSheet(brief), brief, {
    liked: list(
      'These songs play there already; what comes belongs with them and repeats none of them',
      brief.liked.slice(-12),
    ),
  })

/** The idea the first ones begin at, as a writer is told. */
const beginsAt = ({ from }: MusicBrief): SoundIdea | null =>
  from === null ? null : { name: from.name, prompt: SongPrompt.bare(from.prompt) }

export const MusicBrief = { of, words, beginsAt, askedSeconds } as const
