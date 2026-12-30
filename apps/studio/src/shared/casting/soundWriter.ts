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
  'You answer with one JSON object and nothing else.',
].join(' ')

const LISTENER = [
  'You prepare a listening test. A listener hears one short recording, knows nothing else, and answers yes or no.',
  'You answer with one JSON object and nothing else.',
].join(' ')

const YES = 8
const NO = 2
const { CAPTIONS, asking } = Writing

const questions = (brief: SoundBrief): Asked<Listening> => ({
  messages: asking(LISTENER, [
    SoundBrief.words(brief),
    '',
    `Write ${YES} questions to which the right sound answers yes, and ${NO} to which it answers no.`,
    'Each asks one thing that can be heard in this one recording: what sounds, what happens to it, its material, its',
    'size, its weight, how it begins, how it ends, the room, the mood. Never ask how often it comes, how loud it is,',
    'nor anything of the game, the screen or a player. At most 15 words each. No two may ask the same.',
    'The two that want no name what would spoil it, such as a voice or music.',
    `Then write ${CAPTIONS} captions of the right sound, as a sound library labels a recording, at most 15 words each.`,
    '',
    `Answer: {"listen": [${YES} questions], "never": [${NO} questions], "captions": [${CAPTIONS} captions]}`,
  ]),
  maxTokens: 700,
  read: Writing.listening({ yes: YES, no: NO }),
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

/** How ideas may differ (castings.md, Sounds). */
const AXES = ['what sounds', 'what happens to it', 'its matter', 'its room', 'its manner'] as const

const HOW_A_PROMPT_READS = [
  `prompt: one or two sentences of at most ${WORDS_MOST} words, as a sound library labels a recording: the object and its`,
  'material, what is done to it and how fast it is over, then the microphone and the room. Only what is heard.',
  'Never a word of the game itself, never what to leave out, never music, never speech.',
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
      `Write ${FIRST_IDEAS} ideas for the sound of this moment. Each differs from the first in one of these alone, and`,
      `each of these is used: ${AXES.join(', ')}. No two may be the same thing in other words.`,
      'name: one to three words, what a person would call the sound, such as "Knot on wood". No two alike.',
      ...HOW_A_PROMPT_READS,
      '',
      `Answer: {"ideas": [["name", "prompt"], ...]}, ${FIRST_IDEAS} of them.`,
    ]),
    maxTokens: 1_000,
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
    'Write each of them anew: one whole prompt that keeps what is right and repairs what is not heard.',
    'It is no longer than it was. Change the thing, its material or how it is moved, never only the adjectives.',
    'name: one to three words, what a person would call the sound now.',
    ...HOW_A_PROMPT_READS,
    '',
    `Answer: {"ideas": [["id", "name", "prompt"], ...]}, for ${heard.map((one) => one.id).join(', ')}.`,
  ]),
  maxTokens: 600,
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
    ...HOW_A_PROMPT_READS,
    '',
    'Answer: {"name": "...", "prompt": "..."}',
  ]),
  maxTokens: 200,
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
