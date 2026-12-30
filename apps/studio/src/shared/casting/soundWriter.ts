import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { SoundPrompt } from '../audition/soundPrompt'
import { firstJsonObject, textOf } from '../brainstorm/wordsAnswer'
import { Result } from '../kernel'
import { JudgeLimits, type JudgeQuestion } from '../types/audioJudge'
import { SoundBrief } from './soundBrief'

/**
 * The writer of a casting (docs/specs/010-audition/castings.md, Sounds): a language model turns a brief into questions
 * and ideas, and rewrites an idea after it was heard. What it answers is untrusted text: it is read strictly here, and
 * an answer that does not read is none.
 */

export type Message = { readonly role: 'system' | 'user'; readonly content: string }
type Read<Answer> = (answer: unknown) => Result<Answer, { readonly message: string }>

/** What a casting asks the words model: how long it may answer, how that reads, and what a local studio answers. */
export type Asked<Answer> = {
  readonly messages: readonly Message[]
  readonly maxTokens: number
  readonly read: Read<Answer>
  readonly fixed: () => Answer
}

const FOLEY = [
  'You are a foley artist who has recorded the sounds of many games.',
  'You think of real things that can be struck, dropped, torn, plucked, rubbed or blown, and record them close by.',
  'You answer with one JSON object and nothing else.',
].join(' ')

const LISTENER = [
  'You prepare a listening test. A listener hears one short recording, knows nothing else, and answers yes or no.',
  'You answer with one JSON object and nothing else.',
].join(' ')

const asking = (system: string, lines: readonly string[]): readonly Message[] => [
  { role: 'system', content: system },
  { role: 'user', content: lines.join('\n') },
]

/** The first JSON object of an answer, read by `schema`, or `what` it is not. */
const readBy =
  <Answer>(schema: z.ZodType<Answer>, what: string): Read<Answer> =>
  (answer) => {
    const reading = schema.safeParse(firstJsonObject(textOf(answer)))
    return reading.success ? Result.ok(reading.data) : Result.fail({ message: `not ${what}` })
  }

const YES = 8
const NO = 2
const CAPTIONS = 3

export type Listening = {
  readonly questions: readonly JudgeQuestion[]
  /** What the wanted sound is, in the words of a sound library, for its likeness to the takes. */
  readonly captions: readonly string[]
}

const ask = z.string().trim().min(8).max(JudgeLimits.ask)
const listening = z
  .object({
    listen: z.array(ask).min(YES),
    never: z.array(ask).min(NO),
    captions: z.array(z.string().trim().min(8).max(JudgeLimits.caption)).min(1),
  })
  .transform(({ listen, never, captions }): Listening => ({
    questions: [
      ...listen.slice(0, YES).map((one) => ({ ask: one, wants: 'yes' as const })),
      ...never.slice(0, NO).map((one) => ({ ask: one, wants: 'no' as const })),
    ].map((one, index) => ({ id: `q${index + 1}`, ...one })),
    captions: captions.slice(0, CAPTIONS),
  }))
  .refine(
    ({ questions }) =>
      new Set(questions.map((one) => one.ask.toLowerCase())).size === questions.length,
  )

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
  read: readBy(listening, `${YES} and ${NO} questions apart`),
  fixed: () => ({
    questions: [
      ...[
        'Is it one single sound?',
        'Does it begin at once?',
        'Does it end by itself?',
        'Is it recorded close by?',
        'Is it a sound of a real thing?',
        'Is it short and clear?',
        'Is the room around it small?',
        'Is it pleasant to hear again?',
      ].map((one) => ({ ask: one, wants: 'yes' as const })),
      ...['Is there a voice?', 'Is there music?'].map((one) => ({
        ask: one,
        wants: 'no' as const,
      })),
    ].map((one, index) => ({ id: `q${index + 1}`, ...one })),
    captions: [`${brief.moment.name}, recorded close by`],
  }),
})

/** How many ideas a casting begins with. */
export const FIRST_IDEAS = 8
/** The longest an idea's words may be; a rewritten one may be as long as the one before it. */
const WORDS_MOST = 35
const PROMPT_MOST = 400

const name = z.string().trim().min(2).max(32)
const prompt = z.string().trim().min(12).max(PROMPT_MOST)

/** How ideas may differ (castings.md, Sounds). */
const AXES = ['what sounds', 'what happens to it', 'its matter', 'its room', 'its manner'] as const

const firstIdeas = z
  .object({ ideas: z.array(z.tuple([name, prompt])).min(FIRST_IDEAS) })
  .transform(({ ideas }): readonly SoundIdea[] =>
    ideas
      .slice(0, FIRST_IDEAS)
      .map(([called, words]) => ({ name: called, prompt: SoundPrompt.tagged(words) })),
  )
  .refine((ideas) => new Set(ideas.map((one) => one.name.toLowerCase())).size === ideas.length)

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
    read: readBy(firstIdeas, `${FIRST_IDEAS} ideas apart`),
    fixed: () =>
      Array.from({ length: FIRST_IDEAS }, (_, index) => ({
        name: `Way ${index + 1}`,
        prompt: SoundPrompt.tagged(
          `${begins?.prompt ?? brief.moment.when}, recorded close by, way ${index + 1}`,
        ),
      })),
  }
}

/** An idea that was heard, and what became of it: what the writer gets back. */
export type HeardIdea = SoundIdea & {
  readonly id: string
  /** The questions its takes meet, and those they do not. */
  readonly keep: readonly string[]
  readonly repair: readonly string[]
  /** What the judge would change. */
  readonly notes: readonly string[]
}

const countWords = (text: string): number => text.split(/\s+/u).filter(Boolean).length

/** The rewritten ideas of an answer by the id of what they were; one longer than it was is left out. */
const rewritten =
  (heard: readonly HeardIdea[]): Read<ReadonlyMap<string, SoundIdea>> =>
  (answer) => {
    const reading = readBy(
      z.object({ ideas: z.array(z.tuple([z.string(), name, prompt])) }),
      'ideas by their ids',
    )(answer)
    if (!reading.ok) return reading
    const before = new Map(heard.map((one) => [one.id, countWords(SoundPrompt.bare(one.prompt))]))
    const kept = reading.value.ideas.filter(
      ([id, , words]) => countWords(words) <= Math.max(WORDS_MOST, before.get(id) ?? 0),
    )
    const ideasById = new Map(
      kept.flatMap(([id, called, words]) =>
        before.has(id) ? [[id, { name: called, prompt: SoundPrompt.tagged(words) }] as const] : [],
      ),
    )
    return ideasById.size === 0
      ? Result.fail({ message: 'no idea of those that were heard' })
      : Result.ok(ideasById)
  }

const NOTES_MOST = 3

const rewriting = (
  brief: SoundBrief,
  heard: readonly HeardIdea[],
): Asked<ReadonlyMap<string, SoundIdea>> => ({
  messages: asking(FOLEY, [
    SoundBrief.words(brief),
    '',
    'These ideas were recorded, and a listener heard them:',
    ...heard.flatMap((one) => [
      '',
      `${one.id}: ${one.name}. "${SoundPrompt.bare(one.prompt)}"`,
      ...(one.keep.length === 0 ? [] : [`What is right and must stay: ${one.keep.join(' ')}`]),
      ...(one.repair.length === 0 ? [] : [`What is not heard yet: ${one.repair.join(' ')}`]),
      ...(one.notes.length === 0
        ? []
        : [`What the listener would change: ${one.notes.slice(0, NOTES_MOST).join(' ')}`]),
    ]),
    '',
    'Write each of them anew: one whole prompt that keeps what is right and repairs what is not heard.',
    'It is no longer than it was. Change the thing, its material or how it is moved, never only the adjectives.',
    'name: one to three words, what a person would call the sound now.',
    ...HOW_A_PROMPT_READS,
    '',
    `Answer: {"ideas": [["id", "name", "prompt"], ...]}, for ${heard.map((one) => one.id).join(', ')}.`,
  ]),
  maxTokens: 600,
  read: rewritten(heard),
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
  read: readBy(
    z
      .object({ name, prompt })
      .transform((one): SoundIdea => ({ name: one.name, prompt: SoundPrompt.tagged(one.prompt) })),
    'a name and a prompt',
  ),
  fixed: () => ({
    name: from.name,
    prompt: SoundPrompt.tagged(`${SoundPrompt.bare(from.prompt).replace(/\.$/u, '')}, ${wish}`),
  }),
})

export const SoundWriter = { questions, ideas, rewriting, changing } as const
