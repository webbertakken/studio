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
  'You answer in plain lines, in the form you are asked for, and write nothing else.',
].join(' ')

const LISTENER = [
  'You prepare a listening test. A listener hears one song from beginning to end, knows nothing else, and answers yes or no.',
  'You answer in plain lines, in the form you are asked for, and write nothing else.',
].join(' ')

const { asking } = Writing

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
    'First write what the right song sounds like, in one line of 20 to 35 words: its style, what plays and how, its pace, how',
    'dark or bright it is, the room, the mood. Only what instruments play: the game makes its own rain, waves, wind and',
    'footsteps, so neither the line nor a question has them. Begin with SONG:',
    `Then write ${YES} questions to which that song answers yes. Each asks one thing of the line you wrote, in words anybody`,
    'knows, and each another: its pace, how dark it is, how soft it begins, the room, the mood, and one of what plays. All of',
    'them must be true of one and the same song. Begin each with YES:',
    `Then write ${NO} question to which it answers no: what would take a listener out of this place. Begin it with NO:`,
    'A question has at most 12 words. Never ask how loud or how long it is, nor of the game, the screen, the player, or sounds',
    'that are no music. Do not ask about voices, solos or whether it stays in the background: that is asked already.',
    '',
    'For a night train, the answer would begin like this:',
    'SONG: Slow, dark electronica: a felt piano repeats two chords far back in a wide room, over a round bass and a soft pulse.',
    'YES: Is there a soft piano?',
    'YES: Is it slow?',
    'NO: Is there a bright, hard drum?',
  ]),
  maxTokens: 700,
  temperature: Writing.FREE.questions,
  read: Writing.listening({ label: 'SONG', yes: YES, no: NO, always: ALWAYS }),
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

/** How ideas differ: each has its own way, as a small model left to itself writes one song four times. */
const WAYS = [
  'the plainest one: the instruments that the theme names, soft and slow, at 55 to 65 beats a minute',
  'no beat at all: long chords that swell and fade into each other, and nothing else',
  'electronic: a soft, muffled pulse at 70 to 80 beats a minute and a round bass under warm chords',
  'two or three acoustic instruments alone, sparse, in free time, with much room between the notes',
] as const

const HOW_A_PROMPT_READS = [
  `prompt: three or four sentences, 40 to ${WORDS_MOST} words. First the style, the mood, and the pace in beats a minute or that`,
  'there is no beat; then what plays, how softly and how far back in the room; then the bass and what fills the space behind.',
  'Every instrument repeats a short pattern or holds chords: none has a melody. Sounds are rounded, with soft attacks and no',
  'bright top end. Only instruments: no rain, waves, thunder, footsteps or voices, as the game makes those itself.',
  'Never a word of the game, no names of artists or songs, no pictures: say what is heard.',
]

const FORM = 'One line each, three parts with a bar between them:'
const EXAMPLE = [
  'For a night train, one line would be:',
  '1 | Sleeping Car | Slow, dark electronica at 72 beats a minute, calm and a little sad. A felt piano repeats two chords far back in a wide room. A round bass holds one note under it, and a soft, muffled pulse keeps time. Warm pads and a little tape hiss fill the space behind.',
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
      `Write ${FIRST_IDEAS} ideas for the music of this place. All belong to it, and each is of another kind:`,
      ...WAYS.map((way, index) => `${index + 1}: ${way}`),
      'No two share an instrument, and what fills the space behind is another thing in each.',
      'name: one to three plain words, what the song could be called. No two alike.',
      ...HOW_A_PROMPT_READS,
      '',
      ...EXAMPLE,
      '',
      `${FORM} number | name | prompt. Write ${FIRST_IDEAS} lines.`,
    ]),
    maxTokens: 1_100,
    temperature: Writing.FREE.ideas,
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
    'First write for each what you change so that what is not so yet becomes so, in at most 15 words: the pace, how low or',
    'dark it is played, or one instrument for another. Begin each of these lines with CHANGE.',
    'Then write each anew: one whole prompt with that change in it, no longer than it was. All else stays: an electronic song',
    'stays electronic, a song without a beat gets none, and no two of them become alike.',
    'name: one to three words, what the song could be called now.',
    ...HOW_A_PROMPT_READS,
    '',
    `${FORM} id | name | prompt. After the lines with CHANGE write ${heard.length} lines, one for each of ${heard.map((one) => one.id).join(', ')}.`,
  ]),
  maxTokens: 700,
  temperature: Writing.FREE.rewriting,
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
    `${FORM} 1 | name | prompt. Write one line.`,
  ]),
  maxTokens: 350,
  temperature: Writing.FREE.rewriting,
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
