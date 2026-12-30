import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { firstJsonObject, textOf } from '../brainstorm/wordsAnswer'
import { Result } from '../kernel'
import { JudgeLimits, type JudgeQuestion } from '../types/audioJudge'

/**
 * What the writers of sounds and of songs share (docs/specs/010-audition/castings.md): a language model turns a brief
 * into questions and ideas, and rewrites an idea after it was heard. What it answers is untrusted text: it is read
 * strictly here, and an answer that does not read is none.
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

export type Listening = {
  readonly questions: readonly JudgeQuestion[]
  /** What is wanted, in the words of a sound library, for its likeness to the takes. */
  readonly captions: readonly string[]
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

/** What the writer of a casting is asked, one after the other. */
export type CastingWriter = {
  readonly questions: () => Asked<Listening>
  readonly ideas: () => Asked<readonly SoundIdea[]>
  /** The ideas of the answer stand under the ids of those they were. */
  readonly rewriting: (heard: readonly HeardIdea[]) => Asked<ReadonlyMap<string, SoundIdea>>
  /** The words of one take changed by a wish: the rest of them stays. */
  readonly changing: (from: SoundIdea, wish: string) => Asked<SoundIdea>
}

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

/** So many captions are asked for. */
const CAPTIONS = 3

type Unnumbered = Omit<JudgeQuestion, 'id'>

const numbered = (questions: readonly Unnumbered[]): readonly JudgeQuestion[] =>
  questions.map((one, index) => ({ id: `q${index + 1}`, ...one }))

const wanting = (wants: JudgeQuestion['wants'], asks: readonly string[]): readonly Unnumbered[] =>
  asks.map((ask) => ({ ask, wants }))

const ask = z.string().trim().min(8).max(JudgeLimits.ask)

/** Reads `yes` questions that want yes and `no` that want no; `always` are asked besides, whatever the writer says. */
const listening = ({
  yes,
  no,
  always = [],
}: {
  readonly yes: number
  readonly no: number
  readonly always?: readonly Unnumbered[]
}): Read<Listening> =>
  readBy(
    z
      .object({
        listen: z.array(ask).min(yes),
        never: z.array(ask).min(no),
        captions: z.array(z.string().trim().min(8).max(JudgeLimits.caption)).min(1),
      })
      .transform(({ listen, never, captions }): Listening => {
        const own = [...wanting('yes', listen.slice(0, yes)), ...wanting('no', never.slice(0, no))]
        return { questions: numbered([...own, ...always]), captions: captions.slice(0, CAPTIONS) }
      })
      .refine(
        ({ questions }) =>
          new Set(questions.map((one) => one.ask.toLowerCase())).size === questions.length,
      ),
    `${yes} and ${no} questions apart`,
  )

const name = z.string().trim().min(2).max(32)

/** How the words of one kind of take are read, and marked for the model that makes it. */
type Wording = {
  readonly prompt: z.ZodType<string>
  readonly tagged: (prompt: string) => string
}

/** Reads `count` ideas that are called apart. */
const ideas = (count: number, { prompt, tagged }: Wording): Read<readonly SoundIdea[]> =>
  readBy(
    z
      .object({ ideas: z.array(z.tuple([name, prompt])).min(count) })
      .transform(({ ideas: all }): readonly SoundIdea[] =>
        all.slice(0, count).map(([called, words]) => ({ name: called, prompt: tagged(words) })),
      )
      .refine((all) => new Set(all.map((one) => one.name.toLowerCase())).size === all.length),
    `${count} ideas apart`,
  )

const countWords = (text: string): number => text.split(/\s+/u).filter(Boolean).length

/** Reads rewritten ideas by the id of what they were; one longer than it was, and than `most` words, is left out. */
const rewritten =
  (
    heard: readonly HeardIdea[],
    { prompt, tagged, most }: Wording & { readonly most: number },
  ): Read<ReadonlyMap<string, SoundIdea>> =>
  (answer) => {
    const reading = readBy(
      z.object({ ideas: z.array(z.tuple([z.string(), name, prompt])) }),
      'ideas by their ids',
    )(answer)
    if (!reading.ok) return reading
    const before = new Map(heard.map((one) => [one.id, countWords(one.prompt)]))
    const ideasById = new Map(
      reading.value.ideas.flatMap(([id, called, words]) => {
        const was = before.get(id)
        return was === undefined || countWords(words) > Math.max(most, was)
          ? []
          : [[id, { name: called, prompt: tagged(words) }] as const]
      }),
    )
    return ideasById.size === 0
      ? Result.fail({ message: 'no idea of those that were heard' })
      : Result.ok(ideasById)
  }

/** Reads one idea. */
const one = ({ prompt, tagged }: Wording): Read<SoundIdea> =>
  readBy(
    z
      .object({ name, prompt })
      .transform((idea): SoundIdea => ({ name: idea.name, prompt: tagged(idea.prompt) })),
    'a name and a prompt',
  )

const NOTES_MOST = 3

/** What became of each idea, as the writer is told. */
const toldOf = (heard: readonly HeardIdea[]): readonly string[] =>
  heard.flatMap(({ id, name: called, prompt, keep, repair, notes }) => [
    '',
    `${id}: ${called}. "${prompt}"`,
    ...(keep.length === 0 ? [] : [`What is right and must stay: ${keep.join(' ')}`]),
    ...(repair.length === 0 ? [] : [`What is not heard yet: ${repair.join(' ')}`]),
    ...(notes.length === 0
      ? []
      : [`What the listener would change: ${notes.slice(0, NOTES_MOST).join(' ')}`]),
  ])

export const Writing = {
  CAPTIONS,
  asking,
  numbered,
  wanting,
  listening,
  ideas,
  rewritten,
  one,
  toldOf,
} as const
