import { z } from 'zod'
import { firstJsonObject, textOf } from '../brainstorm/wordsAnswer'
import { Result } from '../kernel'
import type { SoundIdea } from './auditionApi'
import type { CueSheet, Moment } from './cueSheet'

/**
 * Ten new ideas for a moment, from close to a sound a person likes to far from it (docs/specs/010-audition/audition.md,
 * Sounds, "Other words"). What a language model answers is untrusted text: it is read strictly here, and shown as text.
 */

/** How many are asked for, and stand in a row. */
export const TEN = 10

/** The longest prompt that is kept, in characters: two sentences of a sound library's label. */
const PROMPT_MOST = 400
const NAME_MOST = 32

/** What the sound model is told besides an idea's words: the tag its library gives a sound effect. */
const TAG = 'TrackType: SFX'

type Message = { readonly role: 'system' | 'user'; readonly content: string }

const SYSTEM = [
  'You are a foley artist who has recorded the sounds of many games.',
  'You think of real things that can be struck, dropped, torn, plucked, rubbed or blown, and record them close by.',
  'You answer with one JSON object and nothing else.',
].join(' ')

/** How far the ten lie from the sound, `far` from 0 to 1: what stays, and what must change. */
const DISTANCES = [
  {
    upTo: 0.4,
    name: 'The same thing, another way',
    asks: [
      'Stay close to it: the same object or its nearest kin, and the same kind of sound. Change one thing each time:',
      'how it is struck or moved, how hard, its size, what it lies on, or the room. A listener should hear a sibling.',
    ],
  },
  {
    upTo: 0.75,
    name: 'Another thing, the same feeling',
    asks: [
      'Keep its feeling: its weight, its speed, and whether it is good or bad news. Change the thing itself: ten other',
      'objects, no two of one material. A listener should hear a cousin.',
    ],
  },
  {
    upTo: 1,
    name: 'Something else altogether',
    asks: [
      'Leave it behind: nothing of its material, its object or its kind of sound comes back. Ten things that lie as far',
      'apart from each other as they can, and that still tell what happens on the screen. Surprise him.',
    ],
  },
] as const

const distanceOf = (far: number): (typeof DISTANCES)[number] =>
  DISTANCES.find(({ upTo }) => far <= upTo) ?? DISTANCES[2]

const lasts = ({ sound }: Moment): string =>
  sound?.loop
    ? `It is held and comes round every ${sound.seconds} seconds.`
    : `It lasts ${sound?.seconds ?? 1} seconds at most and strikes at once.`

type Asked = {
  /** The sound the ten are made from. */
  readonly from: SoundIdea
  readonly far: number
  /** The names of the sounds the moment has: none of them comes back. */
  readonly heard: readonly string[]
}

const messages = (
  { name, about, sound }: CueSheet,
  moment: Moment,
  { from, far, heard }: Asked,
): readonly Message[] => [
  { role: 'system', content: SYSTEM },
  {
    role: 'user',
    content: [
      `The game: ${name}. ${about}`,
      `How it should sound: ${sound}`,
      '',
      `The moment: ${moment.name}. ${moment.when}.${moment.picture === undefined ? '' : ` On the screen: ${moment.picture.alt}.`}`,
      lasts(moment),
      ...(moment.sound?.heard === undefined
        ? []
        : [`What should be heard: ${moment.sound.heard}.`]),
      '',
      `He likes this sound: ${from.name}. It was asked for with: "${bare(from.prompt)}"`,
      ...distanceOf(far).asks,
      ...(heard.length === 0 ? [] : [`He has these already: ${heard.join(', ')}.`]),
      '',
      `Write ${TEN} sounds.`,
      'name: one to three words, what a person would call the sound, such as "Knot on wood". No two alike.',
      'prompt: one or two sentences of at most 35 words, as a sound library labels a recording: the object and its',
      'material, what is done to it and how fast it is over, then the microphone and the room. Only what is heard.',
      'Never a word of the game itself, never what to leave out, never music, never speech.',
      '',
      `Answer: {"ideas": [["name", "prompt"], ...]}, ${TEN} of them.`,
    ].join('\n'),
  },
]

const bare = (prompt: string): string => prompt.replace(TAG, '').trim()

/** An idea as the sound model is asked for it. */
const promptOf = (prompt: string): string => `${bare(prompt).replace(/[.\s]*$/u, '.')} ${TAG}`

const name = z.string().trim().min(2).max(NAME_MOST)
const prompt = z.string().trim().min(12).max(PROMPT_MOST)
const answered = z.object({
  ideas: z
    .array(
      z
        .union([z.object({ name, prompt }), z.tuple([name, prompt])])
        .transform((one): SoundIdea =>
          Array.isArray(one) ? { name: one[0], prompt: one[1] } : one,
        ),
    )
    .min(TEN),
})

/** The ten ideas of an answer, each asked as the sound model wants it; an answer that does not hold ten apart is none. */
const read = (answer: unknown): Result<readonly SoundIdea[], { readonly message: string }> => {
  const reading = answered.safeParse(firstJsonObject(textOf(answer)))
  if (!reading.success) return Result.fail({ message: `not ${TEN} ideas` })
  const ideas = reading.data.ideas.slice(0, TEN)
  const names = new Set(ideas.map((one) => one.name.toLowerCase()))
  if (names.size < TEN) return Result.fail({ message: `fewer than ${TEN} names apart` })
  return Result.ok(ideas.map((one) => ({ name: one.name, prompt: promptOf(one.prompt) })))
}

/** What a local studio answers, which has no words model. */
const fixed = (from: SoundIdea): readonly SoundIdea[] =>
  Array.from({ length: TEN }, (_, index) => ({
    name: `Way ${index + 1}`,
    prompt: promptOf(`${bare(from.prompt)} Recorded another way, number ${index + 1}`),
  }))

export const OtherWords = { distanceOf, messages, read, fixed } as const
