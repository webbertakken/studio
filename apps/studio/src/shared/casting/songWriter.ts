import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { SongPrompt } from '../audition/songPrompt'
import { CASTING_PLANS } from './castingPlan'
import {
  type Asked,
  type CastingWriter,
  type HeardIdea,
  type Listening,
  Writing,
} from './castingWriter'
import { MusicBrief } from './musicBrief'

/** The writer of a casting of songs (docs/specs/010-audition/castings.md, Music). */

const COMPOSER = [
  'You compose background music for games: warm rooms of sound that a player hardly notices and would miss at once.',
  'You describe a song the way a producer briefs a studio: which instruments, how they are played, how far back they are.',
  'You answer with one JSON object and nothing else.',
].join(' ')

const LISTENER = [
  'You prepare a listening test. A listener hears one song from beginning to end, knows nothing else, and answers yes or no.',
  'You answer with one JSON object and nothing else.',
].join(' ')

const { CAPTIONS, asking } = Writing

const YES = 6
const NO = 1
/** Music of a game stays behind it, whatever its sheet says: every song is asked for that. */
const ALWAYS = [
  ...Writing.wanting('yes', ['Does it stay in the background, as an even atmosphere?']),
  ...Writing.wanting('no', [
    'Is there a melody or a solo that asks for attention?',
    'Is there a voice that sings or speaks?',
  ]),
]

const questions = (brief: MusicBrief): Asked<Listening> => ({
  messages: asking(LISTENER, [
    MusicBrief.words(brief),
    '',
    `Write ${YES} questions to which the right song answers yes, and ${NO} to which it answers no.`,
    'Each asks one thing that can be heard in the song: an instrument, how it is played, the beat, the pace, how bright',
    'or dark it is, the room, the mood, the style. Never ask how long or how loud it is, nor anything of the game, the',
    'screen or a player. At most 15 words each. No two may ask the same.',
    'The one that wants no names what would take the listener out of this place.',
    'Do not ask about voices, solos or whether it stays in the background: that is asked already.',
    `Then write ${CAPTIONS} captions of the right song, as a music library labels one, at most 20 words each.`,
    '',
    `Answer: {"listen": [${YES} questions], "never": [${NO} question], "captions": [${CAPTIONS} captions]}`,
  ]),
  maxTokens: 700,
  read: Writing.listening({ yes: YES, no: NO, always: ALWAYS }),
  fixed: () => ({
    questions: Writing.numbered([
      ...Writing.wanting('yes', [
        'Is it calm?',
        'Is it warm rather than bright?',
        'Does it keep one steady pace?',
        'Are the instruments soft?',
        'Is there room around the instruments?',
        'Does it sound the same from beginning to end?',
      ]),
      ...Writing.wanting('no', ['Is it hurried?']),
      ...ALWAYS,
    ]),
    captions: [`${brief.place.name}, a calm instrumental`],
  }),
})

const FIRST_IDEAS = CASTING_PLANS.music.ideas
/** The longest an idea's words may be; a rewritten one may be as long as the one before it. */
const WORDS_MOST = 90

const wordingOf = ({ cue }: MusicBrief) => ({
  prompt: z.string().trim().min(40).max(800),
  tagged: (prompt: string) => SongPrompt.tagged(prompt, cue),
})

const HOW_A_PROMPT_READS = [
  `prompt: three to five sentences, 50 to ${WORDS_MOST} words: the style, the mood and the pace in beats a minute, or that`,
  'there is no beat; then what plays, how softly and how far back in the room; the bass; what fills the space behind.',
  'Sounds are rounded, with soft attacks and no bright top end. One steady texture carries the whole song.',
  'Only what is heard: never a word of the game itself, no names of artists or songs, nothing of voices.',
]

const ideas = (brief: MusicBrief): Asked<readonly SoundIdea[]> => {
  const begins = MusicBrief.beginsAt(brief)
  return {
    messages: asking(COMPOSER, [
      MusicBrief.words(brief),
      '',
      ...(begins === null
        ? []
        : [
            `Begin at this one, which he has in hand: ${begins.name}. It was asked for with: "${begins.prompt}"`,
            'The first idea is that one with his wishes in it. The others stay near it.',
          ]),
      `Write ${FIRST_IDEAS} ideas for the music of this place. All belong to it, and each is of another kind: another`,
      'style, other instruments, another pace; one of them has no beat at all.',
      'name: one to three words, what the song could be called, such as "Rain on Brass". No two alike.',
      ...HOW_A_PROMPT_READS,
      '',
      `Answer: {"ideas": [["name", "prompt"], ...]}, ${FIRST_IDEAS} of them.`,
    ]),
    maxTokens: 1_100,
    read: Writing.ideas(FIRST_IDEAS, wordingOf(brief)),
    fixed: () =>
      Array.from({ length: FIRST_IDEAS }, (_, index) => ({
        name: `Way ${index + 1}`,
        prompt: SongPrompt.tagged(
          `${begins?.prompt ?? `Soft and warm ambient music for ${brief.place.name}`}, way ${index + 1}`,
          brief.cue,
        ),
      })),
  }
}

const rewriting = (
  brief: MusicBrief,
  heard: readonly HeardIdea[],
): Asked<ReadonlyMap<string, SoundIdea>> => ({
  messages: asking(COMPOSER, [
    MusicBrief.words(brief),
    '',
    'Songs were made of these ideas, and a listener heard them:',
    ...Writing.toldOf(heard),
    '',
    'Write each of them anew: one whole prompt that keeps what is right and repairs what is not heard.',
    'It is no longer than it was. Change the instruments, how they are played or the pace, never only the adjectives.',
    'name: one to three words, what the song could be called now.',
    ...HOW_A_PROMPT_READS,
    '',
    `Answer: {"ideas": [["id", "name", "prompt"], ...]}, for ${heard.map((one) => one.id).join(', ')}.`,
  ]),
  maxTokens: 700,
  read: Writing.rewritten(heard, { ...wordingOf(brief), most: WORDS_MOST }),
  fixed: () =>
    new Map(
      heard.map((one) => [
        one.id,
        {
          name: one.name,
          prompt: SongPrompt.tagged(`${one.prompt.replace(/\.$/u, '')}, softer`, brief.cue),
        },
      ]),
    ),
})

/** The words of one song changed by a wish: the rest of them stays. */
const changing = (brief: MusicBrief, from: SoundIdea, wish: string): Asked<SoundIdea> => ({
  messages: asking(COMPOSER, [
    MusicBrief.words(brief),
    '',
    `He has this song in hand: ${from.name}. It was asked for with: "${SongPrompt.bare(from.prompt)}"`,
    `He wishes: ${wish}`,
    'Write its prompt anew, so that the wish comes true. Whatever the wish does not touch stays as it is.',
    'name: one to three words, what the song could be called now.',
    ...HOW_A_PROMPT_READS,
    '',
    'Answer: {"name": "...", "prompt": "..."}',
  ]),
  maxTokens: 350,
  read: Writing.one(wordingOf(brief)),
  fixed: () => ({
    name: from.name,
    prompt: SongPrompt.tagged(
      `${SongPrompt.bare(from.prompt).replace(/\.$/u, '')}, ${wish}`,
      brief.cue,
    ),
  }),
})

/** The writer of the songs of one place. */
const of = (brief: MusicBrief): CastingWriter => ({
  questions: () => questions(brief),
  ideas: () => ideas(brief),
  rewriting: (heard) => rewriting(brief, heard),
  changing: (from, wish) => changing(brief, from, wish),
})

export const SongWriter = { of, questions, ideas, rewriting, changing } as const
