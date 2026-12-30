import type { CueSheet, Moment } from '../audition/cueSheet'
import type { JudgeSubject } from '../types/audioJudge'
import type { Since } from './briefWords'
import type { CastingWriter } from './castingWriter'
import { MusicBrief, musicBrief } from './musicBrief'
import { SongWriter } from './songWriter'
import { SoundBrief, soundBrief } from './soundBrief'
import { SoundWriter } from './soundWriter'

/**
 * What a casting is for: the sounds of a moment, or the songs of a place (docs/specs/010-audition/castings.md). What
 * differs between the two in words stands here, so that the steps of a casting ask and do not tell them apart.
 */
export type CastingMatter =
  | { readonly subject: 'sound'; readonly brief: SoundBrief }
  | { readonly subject: 'music'; readonly brief: MusicBrief }

/** What a casting at a moment is for; null when the moment has no such sound or music. */
const of = (
  subject: JudgeSubject,
  { sheet, moment }: { readonly sheet: CueSheet; readonly moment: Moment },
  since: Partial<Since> = {},
): CastingMatter | null => {
  if (subject === 'sound') {
    const brief = SoundBrief.of(sheet, moment, since)
    return brief && { subject, brief }
  }
  const brief = MusicBrief.of(sheet, moment, since)
  return brief && { subject, brief }
}

/** A brief as it was kept. */
const read = (subject: JudgeSubject, brief: unknown): CastingMatter =>
  subject === 'sound'
    ? { subject, brief: soundBrief.parse(brief) }
    : { subject, brief: musicBrief.parse(brief) }

const words = (matter: CastingMatter): string =>
  matter.subject === 'sound' ? SoundBrief.words(matter.brief) : MusicBrief.words(matter.brief)

const writer = (matter: CastingMatter): CastingWriter =>
  matter.subject === 'sound' ? SoundWriter.of(matter.brief) : SongWriter.of(matter.brief)

/** What a casting is for in a few words: its game, and the moment or the place. */
const about = (matter: CastingMatter): string =>
  matter.subject === 'sound'
    ? `${matter.brief.game}, ${matter.brief.moment.name}`
    : `${matter.brief.game}, ${matter.brief.place.name}`

export const CastingMatter = { of, read, words, writer, about } as const
