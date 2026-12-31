import { z } from 'zod'
import type { SoundIdea } from '../audition/auditionApi'
import { textOf } from '../brainstorm/wordsAnswer'
import { Result } from '../kernel'
import { JudgeLimits, type JudgeQuestion } from '../types/audioJudge'
import type { Since } from './briefWords'

/**
 * What the writers of sounds and of songs share (docs/specs/010-audition/castings.md): a language model turns a brief
 * into questions and ideas, and rewrites an idea after it was heard. What it answers is untrusted text: it is read
 * strictly here, and an answer that does not read is none.
 */

export type Message = { readonly role: 'system' | 'user'; readonly content: string }
type Read<Answer> = (answer: unknown) => Result<Answer, { readonly message: string }>

/** What a casting asks its writer: how long it may answer, how that reads, and what a local studio answers. */
export type Asked<Answer> = {
  readonly messages: readonly Message[]
  readonly maxCharacters: number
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
  /** One idea alone: what one missed never mends another. */
  readonly rewriting: (heard: HeardIdea) => Asked<SoundIdea>
  /** The words of one take changed by a wish: the rest of them stays. */
  readonly changing: (from: SoundIdea, wish: string) => Asked<SoundIdea>
}

const asking = (system: string, lines: readonly string[]): readonly Message[] => [
  { role: 'system', content: system },
  { role: 'user', content: lines.join('\n') },
]

/**
 * The writer answers in lines and not in JSON: a small model loses a quote or a bracket in every third answer of a
 * dozen sentences, and a line that went wrong then costs only itself.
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

/** What stands in a prompt, and what takes its place. */
type Mend = { readonly was: string; readonly becomes: string }

/** Every line of `number | words that stand there | words that take their place`. */
const mendLines = (lines: readonly string[]): readonly Mend[] =>
  lines.flatMap((line) => {
    const [, was, becomes] =
      /^\W*\d{1,2}\s*[.):|]\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|?$/u.exec(line) ?? []
    return was === undefined || becomes === undefined
      ? []
      : [{ was: phraseOf(was), becomes: phraseOf(becomes) }]
  })

/** Words within a sentence: without the quotes round them, and without the stop behind them. */
const phraseOf = (words: string): string => unquoted(words).replace(/[.,;:\s]+$/u, '')

/** The prompt with one mend in it; as it was when the words to change do not stand there. */
const mendedBy = (prompt: string, { was, becomes }: Mend): string => {
  const at = prompt.toLowerCase().indexOf(was.toLowerCase())
  if (was === '' || at < 0) return prompt
  const isFirst = at === 0
  const words = isFirst ? becomes.charAt(0).toUpperCase() + becomes.slice(1) : becomes
  return prompt.slice(0, at) + words + prompt.slice(at + was.length)
}

/**
 * Reads what to change in the words of an idea that was heard, and changes that alone: whatever the writer does not name
 * stays as it was. Words that do not stand in the prompt change nothing, and an answer that changes nothing does not read:
 * a rewritten idea begins from the same noise, so the same words make the same take.
 */
const mended =
  (heard: HeardIdea, wording: Wording & { readonly most: number }): Read<SoundIdea> =>
  (answer) => {
    const lines = linesOf(answer)
    const prompt = mendLines(lines).reduce(mendedBy, heard.prompt)
    if (prompt === heard.prompt)
      return Result.fail({ message: 'nothing that stands in the prompt' })
    const isLonger = countWords(prompt) > Math.max(wording.most, countWords(heard.prompt))
    if (isLonger || !wording.prompt.safeParse(prompt).success)
      return Result.fail({ message: 'a prompt that is too long' })
    const [called] = labelled(lines, 'NAME').map(unquoted)
    return Result.ok({
      name: name.safeParse(called).data ?? heard.name,
      prompt: wording.tagged(prompt),
    })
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

/** What became of an idea, as the writer is told: what is to change has a number, which its answer begins with. */
const toldOf = ({ prompt, keep, repair, notes }: HeardIdea): readonly string[] => [
  `"${prompt}"`,
  '',
  ...(keep.length === 0 ? [] : [`What is so already and must stay so: ${keep.join(' ')}`]),
  'What is to change:',
  ...[...repair, ...notes.slice(0, NOTES_MOST)].map((words, index) => `${index + 1}: ${words}`),
]

const MENDING = [
  'Mend the words so that each of these comes true, and touch nothing else. For each number write one line with three parts and',
  'a bar between them: number | words that stand in the prompt now, copied exactly | the words that take their place.',
  'The new words are a few more or fewer than the old ones, say what is heard, and never repeat the question.',
] as const
const NAMING = 'Last write NAME: and what it could be called now, in one to three words.'

/** So many words of what was turned down are read: the newest say best what he does not want. */
const TURNED_DOWN_MOST = 6

/** The words of what he turned down, so that the next ones are made from others; nothing when none are known. */
const turnedDown = (
  refused: Since['refused'],
  bare: (prompt: string) => string,
): readonly string[] => {
  const words = [...new Set(refused.flatMap(({ prompt }) => (prompt ? [bare(prompt)] : [])))]
  return words.length === 0
    ? []
    : [
        'He heard what these words made, and turned it down:',
        ...words.slice(-TURNED_DOWN_MOST).map((prompt) => `- ${prompt}`),
        'Write none that is like these: something else sounds, at another pace or in another manner. Where a way that is asked',
        'for would come out like one of them, leave that way and find another.',
      ]
}

export const Writing = {
  turnedDown,
  asking,
  numbered,
  wanting,
  listening,
  ideas,
  mended,
  one,
  toldOf,
  MENDING,
  NAMING,
} as const
