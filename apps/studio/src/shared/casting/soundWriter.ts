import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { SoundPrompt } from '../audition/soundPrompt'
import { CASTING_PLANS } from './castingPlan'
import {
  type Asked,
  type CastingWriter,
  type HeardIdea,
  type Listening,
  Writing,
} from './castingWriter'
import { SoundBrief } from './soundBrief'

/** The writer of a casting of sounds (docs/specs/010-audition/castings.md, Sounds). */

const FOLEY = [
  'You are a foley artist who has recorded the sounds of many games.',
  'You think of real things that can be struck, dropped, torn, plucked, rubbed or blown, and record them close by.',
  'You answer in plain lines, in the form you are asked for, and write nothing else.',
].join(' ')

const LISTENER = [
  'You prepare a listening test. A listener hears one short recording, knows nothing else, and answers yes or no.',
  'You answer in plain lines, in the form you are asked for, and write nothing else.',
].join(' ')

/** What a prompt says of a sound's course: one that is held must not come and go. */
const runs = ({ cue }: SoundBrief): string =>
  cue.loop ? 'that it goes on evenly without a beginning or an end' : 'how it begins and ends'

const YES = 8
const NO = 2
const { asking } = Writing

const questions = (brief: SoundBrief): Asked<Listening> => ({
  messages: asking(LISTENER, [
    SoundBrief.words(brief),
    '',
    `First write what the right recording sounds like, in one line of 15 to 30 words: what sounds, what happens to it, ${runs(brief)},`,
    'how large it is, the room. Begin with SOUND:',
    `Then write ${YES} questions to which that recording answers yes. Each asks one thing of the line you wrote, in words`,
    'anybody knows. All of them must be true of one and the same recording. Begin each with YES:',
    `Then write ${NO} questions to which it answers no: what would spoil it, such as a voice or music. Begin each with NO:`,
    'A question has at most 12 words. Never ask how loud or how often it is, how many seconds it lasts, or of anything a',
    'recording cannot tell: the game, the screen, the player, or other sounds of the place.',
    '',
    'For a letter that is stamped in a post office, the answer would begin like this:',
    'SOUND: A heavy rubber stamp comes down once on a stack of paper, short and dull, on a wooden desk in a small room.',
    'YES: Is it one single thud?',
    'YES: Is something soft pressed on paper?',
    'YES: Is it dull rather than bright?',
    'NO: Does it ring on after the thud?',
  ]),
  maxTokens: 700,
  temperature: Writing.FREE.questions,
  read: Writing.listening({ label: 'SOUND', yes: YES, no: NO }),
  fixed: () => ({
    questions: Writing.numbered([
      ...Writing.wanting('yes', [
        'Is it one single sound?',
        'Does it begin at once?',
        'Does it end by itself?',
        'Is it recorded close by?',
        'Is it a sound of a real thing?',
        'Is it short and clear?',
        'Is the room around it small?',
        'Is it pleasant to hear again?',
      ]),
      ...Writing.wanting('no', ['Is there a voice?', 'Is there music?']),
    ]),
    captions: [`${brief.moment.name}, recorded close by`],
  }),
})

const FIRST_IDEAS = CASTING_PLANS.sound.ideas
/** The longest an idea's words may be; a rewritten one may be as long as the one before it. */
const WORDS_MOST = 35
const PROMPT_MOST = 400

const WORDING = {
  prompt: z.string().trim().min(12).max(PROMPT_MOST),
  tagged: SoundPrompt.tagged,
} as const

/** A small model writes the first of two things alone, however it is asked, so the second is put behind it here. */
const wordingOf = (brief: SoundBrief) => {
  const second = SoundBrief.secondPart(brief)
  return {
    ...WORDING,
    tagged: (prompt: string) =>
      SoundPrompt.tagged(
        second === null || /\bthen\b/iu.test(prompt)
          ? prompt
          : `${prompt.replace(/[.\s]*$/u, '')}, then ${second}`,
      ),
  }
}

/** How ideas may differ (castings.md, Sounds): each has its own way, as a small model left to itself writes one eight times. */
const WAYS = [
  'the THING itself, exactly as the brief has it heard',
  'the THING, made of another material',
  'the THING, larger and heavier',
  'the THING, smaller and lighter',
  'the THING, moved in another way: slower, pressed, rolled, let go',
  'the THING in another room',
  'another real thing whose recording anybody would take for the THING',
  'one more such thing, which nobody would think of first',
] as const

const howAPromptReads = (brief: SoundBrief): readonly string[] => [
  `prompt: one sentence of 12 to ${WORDS_MOST} words, as a sound library labels a recording: the thing and its material, what`,
  `is done to it, ${runs(brief)}, how close and in what room. Only what is heard.`,
  'Never a brand or a kind of microphone, never a number, never a word of the game, never what to leave out, no music, no',
  'speech. The recording must still be what the brief asks for: whoever hears it alone would name that.',
]

const FORM = 'One line each, three parts with a bar between them:'
const EXAMPLE = [
  'For a letter that is stamped in a post office, two lines would be:',
  '1 | Stamp on paper | A heavy rubber stamp pressed once onto a stack of paper, short and dull, close up in a small room.',
  '2 | Cork on leather | A thick cork knocked once on a leather book, soft and dead at once, close up on a wooden desk.',
]

const ideas = (brief: SoundBrief): Asked<readonly SoundIdea[]> => {
  const begins = SoundBrief.beginsAt(brief)
  return {
    messages: asking(FOLEY, [
      SoundBrief.words(brief),
      '',
      ...(begins === null
        ? []
        : [
            `Begin at this one, which he has in hand: ${begins.name}. It was asked for with: "${begins.prompt}"`,
            'The first idea is that one with his wishes in it. The others stay near it.',
          ]),
      'First write the thing that is heard, in the words of the brief, on one line. Begin with THING:',
      `Then write ${FIRST_IDEAS} ideas for its recording:`,
      ...WAYS.map((way, index) => `${index + 1}: ${way}`),
      'When the brief has one thing after another, the THING is all of it, and every idea has all of it.',
      ...(brief.liked.length + brief.refused.length === 0
        ? []
        : [
            'The names of what he has or turned down are only names: none of them stands in a prompt.',
          ]),
      "When the moment is only on the screen, as a press or a purchase, think of a small real thing of the game's world.",
      'name: one to three words, what a person would call the sound, such as "Knot on wood". No two alike.',
      ...howAPromptReads(brief),
      '',
      ...EXAMPLE,
      '',
      `${FORM} number | name | prompt. Write THING: and then ${FIRST_IDEAS} lines.`,
    ]),
    maxTokens: 1_000,
    temperature: Writing.FREE.ideas,
    read: Writing.ideas(FIRST_IDEAS, wordingOf(brief)),
    fixed: () =>
      Array.from({ length: FIRST_IDEAS }, (_, index) => ({
        name: `Way ${index + 1}`,
        prompt: SoundPrompt.tagged(
          `${begins?.prompt ?? brief.moment.when}, recorded close by, way ${index + 1}`,
        ),
      })),
  }
}

const rewriting = (brief: SoundBrief, heard: HeardIdea): Asked<SoundIdea> => ({
  messages: asking(FOLEY, [
    SoundBrief.words(brief),
    '',
    'A sound was made of these words, and a listener heard it:',
    ...Writing.toldOf(heard),
    '',
    ...Writing.MENDING,
    'Change the words that decide it: the thing, its material, what it hits, how it is moved, how it ends, or the room. An',
    'adjective alone changes nothing.',
    Writing.NAMING,
    '',
    'For "A heavy rubber stamp pressed once onto a stack of paper on a wooden desk, close up in a small room.", which was to be',
    'dull and not to ring on, the answer would be:',
    '1 | on a wooden desk | on a thick felt pad',
    '2 | pressed once onto | pressed onto and held down on',
    'NAME: Stamp on felt',
  ]),
  maxTokens: 200,
  temperature: Writing.FREE.rewriting,
  read: Writing.mended(heard, { ...wordingOf(brief), most: WORDS_MOST }),
  fixed: () => ({
    name: heard.name,
    prompt: SoundPrompt.tagged(`${heard.prompt.replace(/\.$/u, '')}, drier`),
  }),
})

/** The words of one sound changed by a wish: the rest of them stays. */
const changing = (brief: SoundBrief, from: SoundIdea, wish: string): Asked<SoundIdea> => ({
  messages: asking(FOLEY, [
    SoundBrief.words(brief),
    '',
    `He has this sound in hand: ${from.name}. It was asked for with: "${SoundPrompt.bare(from.prompt)}"`,
    `He wishes: ${wish}`,
    'Write its prompt anew, so that the wish comes true. Whatever the wish does not touch stays as it is.',
    'name: one to three words, what a person would call the sound now.',
    ...howAPromptReads(brief),
    '',
    `${FORM} 1 | name | prompt. Write one line.`,
  ]),
  maxTokens: 200,
  temperature: Writing.FREE.rewriting,
  read: Writing.one(WORDING),
  fixed: () => ({
    name: from.name,
    prompt: SoundPrompt.tagged(`${SoundPrompt.bare(from.prompt).replace(/\.$/u, '')}, ${wish}`),
  }),
})

/** The writer of the sounds of one moment. */
const of = (brief: SoundBrief): CastingWriter => ({
  questions: () => questions(brief),
  ideas: () => ideas(brief),
  rewriting: (heard) => rewriting(brief, heard),
  changing: (from, wish) => changing(brief, from, wish),
})

export const SoundWriter = { of, questions, ideas, rewriting, changing } as const
