import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { textOf } from '../brainstorm/wordsAnswer'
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
  /** How freely it writes: 0 always says the same. */
  readonly temperature: number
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
  /** The questions its takes meet, and those they do not, each with the answer that is wanted. */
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

/**
 * The writer answers in lines and not in JSON: a small model loses a quote or a bracket in every third answer of a
 * dozen sentences (measured, scripts/casting-words-bench), and a line that went wrong then costs only itself.
 */
const linesOf = (answer: unknown): readonly string[] =>
  textOf(answer)
    .split('\n')
    .map((line) => line.replaceAll(/[*`]/gu, '').trim())
    .filter((line) => line !== '')

/** What stands behind `label`, on every line that begins with it. */
const labelled = (lines: readonly string[], label: string): readonly string[] => {
  const pattern = new RegExp(`^(?:\\W|\\d)*${label}\\s*[:|]\\s*(.+)$`, 'iu')
  return lines.flatMap((line) => pattern.exec(line)?.[1]?.trim() ?? [])
}

type Line = { readonly id: string; readonly name: string; readonly prompt: string }

/** Every line of `id | name | prompt`. */
const ideaLines = (lines: readonly string[]): readonly Line[] =>
  lines.flatMap((line) => {
    const [, id, name, prompt] =
      /^\W*(\d{1,2}[a-h]?)\s*[.):|]\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|?$/iu.exec(line) ?? []
    return id === undefined || name === undefined || prompt === undefined
      ? []
      : [{ id: id.toLowerCase(), name: unquoted(name), prompt: unquoted(prompt) }]
  })

const unquoted = (words: string): string => words.replaceAll(/^["“”']+|["“”']+$/gu, '').trim()

/** Each once, by what `of` says of it, the first of those that are alike. */
const apart = <Item>(items: readonly Item[], of: (item: Item) => string): readonly Item[] => {
  const words = items.map((item) => of(item).toLowerCase())
  return items.filter((_, index) => words.indexOf(words[index] ?? '') === index)
}

/**
 * Questions are to be right, ideas are to differ. The words model is made for 0.15; at 0.9 it loses the thread, its
 * spelling and the form it was asked for (scripts/casting-words-bench).
 */
const FREE = { questions: 0.15, ideas: 0.4, rewriting: 0.3 } as const

type Unnumbered = Omit<JudgeQuestion, 'id'>

const numbered = (questions: readonly Unnumbered[]): readonly JudgeQuestion[] =>
  questions.map((one, index) => ({ id: `q${index + 1}`, ...one }))

const wanting = (wants: JudgeQuestion['wants'], asks: readonly string[]): readonly Unnumbered[] =>
  asks.map((ask) => ({ ask, wants }))

const ask = z.string().min(8).max(JudgeLimits.ask).endsWith('?')
const caption = z.string().min(8).max(JudgeLimits.caption)

/** So large a share of what was asked for is enough: one line that went wrong, or came twice, is no reason to ask anew. */
const ENOUGH = 0.75

/**
 * Reads `yes` questions that want yes and `no` that want no; `always` are asked besides, whatever the writer says. The
 * line behind `label` says what is wanted: the questions were made from it, and it is the caption as well.
 */
const listening =
  ({
    label,
    yes,
    no,
    always = [],
  }: {
    readonly label: string
    readonly yes: number
    readonly no: number
    readonly always?: readonly Unnumbered[]
  }): Read<Listening> =>
  (answer) => {
    const lines = linesOf(answer)
    const asks = (wants: string) =>
      apart(
        labelled(lines, wants).filter((one) => ask.safeParse(one).success),
        (one) => one,
      )
    const [listen, never] = [asks('yes'), asks('no')]
    const captions = labelled(lines, label)
      .map(unquoted)
      .filter((one) => caption.safeParse(one).success)
    if (listen.length < yes * ENOUGH || never.length < no || captions.length === 0)
      return Result.fail({
        message: `${listen.length} of ${yes} questions, ${never.length} of ${no}, ${captions.length === 0 ? 'and no' : 'and a'} line of what is wanted`,
      })
    const own = [...wanting('yes', listen.slice(0, yes)), ...wanting('no', never.slice(0, no))]
    return Result.ok({
      questions: numbered([...own, ...always]),
      captions: captions.slice(0, 1),
    })
  }

const name = z.string().min(2).max(32)

/** How the words of one kind of take are read, and marked for the model that makes it. */
type Wording = {
  readonly prompt: z.ZodType<string>
  readonly tagged: (prompt: string) => string
}

/** The lines whose name and prompt are as long as they may be. */
const readable = (answer: unknown, { prompt }: Wording): readonly Line[] =>
  ideaLines(linesOf(answer)).filter(
    (line) => name.safeParse(line.name).success && prompt.safeParse(line.prompt).success,
  )

/** Reads up to `count` ideas that are called apart. */
const ideas =
  (count: number, wording: Wording): Read<readonly SoundIdea[]> =>
  (answer) => {
    const all = apart(readable(answer, wording), (line) => line.name).slice(0, count)
    return all.length < count * ENOUGH
      ? Result.fail({ message: `${all.length} of ${count} ideas apart` })
      : Result.ok(all.map((line) => ({ name: line.name, prompt: wording.tagged(line.prompt) })))
  }

const countWords = (text: string): number => text.split(/\s+/u).filter(Boolean).length

const wordsAlone = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\d]+/gu, ' ')
    .trim()

/**
 * Reads rewritten ideas by the id of what they were. One longer than it was, and than `most` words, is left out, and so is
 * one that was only written over: a rewritten idea begins from the same noise, so the same words make the same take.
 */
const rewritten =
  (
    heard: readonly HeardIdea[],
    wording: Wording & { readonly most: number },
  ): Read<ReadonlyMap<string, SoundIdea>> =>
  (answer) => {
    const before = new Map(heard.map((one) => [one.id, one.prompt]))
    const ideasById = new Map(
      readable(answer, wording).flatMap(({ id, name: called, prompt }) => {
        const was = before.get(id)
        return was === undefined ||
          wordsAlone(prompt) === wordsAlone(was) ||
          countWords(prompt) > Math.max(wording.most, countWords(was))
          ? []
          : [[id, { name: called, prompt: wording.tagged(prompt) }] as const]
      }),
    )
    return ideasById.size === 0
      ? Result.fail({ message: 'none of the ideas that were heard, changed' })
      : Result.ok(ideasById)
  }

/** Reads one idea. */
const one =
  (wording: Wording): Read<SoundIdea> =>
  (answer) => {
    const [line] = readable(answer, wording)
    return line === undefined
      ? Result.fail({ message: 'no name and prompt' })
      : Result.ok({ name: line.name, prompt: wording.tagged(line.prompt) })
  }

const NOTES_MOST = 3

/** What became of each idea, as the writer is told. */
const toldOf = (heard: readonly HeardIdea[]): readonly string[] =>
  heard.flatMap(({ id, name: called, prompt, keep, repair, notes }) => [
    '',
    `${id}: ${called}. "${prompt}"`,
    ...(keep.length === 0 ? [] : [`What is so already and must stay so: ${keep.join(' ')}`]),
    ...(repair.length === 0 ? [] : [`What must be so and is not yet: ${repair.join(' ')}`]),
    ...(notes.length === 0
      ? []
      : [`What the listener would change: ${notes.slice(0, NOTES_MOST).join(' ')}`]),
  ])

export const Writing = {
  FREE,
  asking,
  numbered,
  wanting,
  listening,
  ideas,
  rewritten,
  one,
  toldOf,
} as const
