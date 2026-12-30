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

const REWRITTEN = [
  'For the letter, had it not been dull and had it rung on, the answer would be:',
  'CHANGE 9a: dull: the wooden desk becomes a thick felt pad. Ringing on: the stamp stays pressed down instead of lifted.',
  '9a | Stamp on felt | A heavy rubber stamp pressed onto a stack of paper on a thick felt pad and held there, short and dull, close up in a small room.',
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
    read: Writing.ideas(FIRST_IDEAS, WORDING),
    fixed: () =>
      Array.from({ length: FIRST_IDEAS }, (_, index) => ({
        name: `Way ${index + 1}`,
        prompt: SoundPrompt.tagged(
          `${begins?.prompt ?? brief.moment.when}, recorded close by, way ${index + 1}`,
        ),
      })),
  }
}

const rewriting = (
  brief: SoundBrief,
  heard: readonly HeardIdea[],
): Asked<ReadonlyMap<string, SoundIdea>> => ({
  messages: asking(FOLEY, [
    SoundBrief.words(brief),
    '',
    'These ideas were recorded, and a listener heard them:',
    ...Writing.toldOf(heard),
    '',
    'What must be so and is not yet is all that changes. First write for each a line that begins with CHANGE: what is missed,',
    'and what in the words decides that, with what it was and what it becomes: the thing, its material, how it is moved, how',
    'it ends, or the room. An adjective alone changes nothing.',
    'Then write each anew: the same prompt with that change in it, no longer than it was. Every other word stays.',
    'name: one to three words, what a person would call the sound now.',
    ...howAPromptReads(brief),
    '',
    ...REWRITTEN,
    '',
    `${FORM} id | name | prompt. After the lines with CHANGE write ${heard.length} lines, one for each of ${heard.map((one) => one.id).join(', ')}.`,
  ]),
  maxTokens: 600,
  temperature: Writing.FREE.rewriting,
  read: Writing.rewritten(heard, { ...WORDING, most: WORDS_MOST }),
  fixed: () =>
    new Map(
      heard.map((one) => [
        one.id,
        {
          name: one.name,
          prompt: SoundPrompt.tagged(`${SoundPrompt.bare(one.prompt).replace(/\.$/u, '')}, drier`),
        },
      ]),
    ),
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
