/**
 * Asking for words (docs/specs/008-brainstorm/brainstorming.md, Words): Claude writes them, on the plan of the studio's
 * owner. Runa hears of each question, asks Claude and brings the answer back. Every part of the studio that wants words
 * asks here: with `ask` where somebody waits at a page, and with `order` where nobody does.
 */
import { database, type Database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import type { StudioEnv } from '../../../server/env'
import {
  LONGEST_ANSWER,
  WORD_CALLS_PER_MINUTE,
  WORDS_LOOK_MS,
  WORDS_WAIT_MS,
} from '../../../shared/brainstorm/limits'
import { REFUSAL_SENTENCES } from '../../../shared/brainstorm/refusals'
import { type PlayerUid, Result, sleep } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import type { BrainstormRefusalCode } from '../../../shared/types/brainstorm'
import { type RunaRelay, runaRelayOf } from './runaRelay'
import { type NewWordsTask, type WordsTask, WordsTasks } from './wordsTasks'

/** Two answers that do not read are one too many: the question is wrong, and not the answer. */
const ATTEMPTS = 2

export type WordsRefusalCode = Extract<BrainstormRefusalCode, `words${string}`>
export type WordsRefusal = { readonly code: WordsRefusalCode; readonly message: string }

/** Words that somebody waits for at a page. */
export type AskedText = Pick<
  NewWordsTask,
  'uid' | 'call' | 'about' | 'messages' | 'maxCharacters'
> & {
  readonly until: Date
}

/** Who writes: the text, or why there is none. */
export type WordsWriter = {
  readonly write: (asked: AskedText) => Promise<Result<string, WordsRefusal>>
}

export type WordsDependencies = {
  /** null where nobody writes. */
  readonly writer: WordsWriter | null
  /** The studio's `MODE`: `development` writes fixed words when there is no writer. */
  readonly mode: string
  readonly now: () => Date
}

/** Why an answer does not read. */
type Unread = { readonly message: string }

export type WordsQuestion<Answer> = {
  /** What kind of words, by name. */
  readonly call: string
  /** What they are for, for whoever reads the exchange. */
  readonly about: string
  readonly messages: NewWordsTask['messages']
  /** The longest answer, in characters. */
  readonly maxCharacters: number
  readonly read: (answer: string) => Result<Answer, Unread>
  /** What a local studio answers, which has nobody to ask. */
  readonly fixed: () => Answer
  /** How long somebody waits, when that is less than usual. */
  readonly waitMs?: number
}

export const wordsRefusal = (code: WordsRefusalCode): WordsRefusal => ({
  code,
  message: REFUSAL_SENTENCES[code],
})

const NOT_PUT = { tooFast: 'wordsTooFast', notYours: 'wordsNotYours' } as const

type Desk = { readonly db: Database; readonly runa: RunaRelay }

const deskOf = (env: StudioEnv): Desk | null => {
  const runa = runaRelayOf(env)
  return runa === null ? null : { db: database(retryableD1(env.STUDIO_DB)), runa }
}

/** Has the relay take a task; false when it did not, and the clock tries again. */
const tell = async ({ db, runa }: Desk, task: WordsTask): Promise<boolean> => {
  const told = await runa.tell(task)
  if (told.ok) await WordsTasks.told(db, task.id, new Date())
  else
    telemetry.degraded('words', 'Runa was not told of words to write', {
      task: task.id,
      call: task.call,
      why: told.violation.message,
    })
  return told.ok
}

/** The task once it has ended; null when it has not by `until`. */
const ended = async ({ db }: Desk, id: string, until: Date): Promise<WordsTask | null> => {
  for (;;) {
    const [task] = await WordsTasks.read(db, [id])
    if (task !== undefined && task.state !== 'waiting') return task
    if (Date.now() + WORDS_LOOK_MS > until.getTime()) return null
    await sleep(WORDS_LOOK_MS)
  }
}

const writerAt = (desk: Desk): WordsWriter => ({
  write: async ({ until, ...asked }) => {
    const { db } = desk
    const id = crypto.randomUUID()
    const now = new Date()
    const put = await WordsTasks.put(db, { id, until, ...asked }, now, WORD_CALLS_PER_MINUTE)
    if (put !== 'put') return Result.fail(wordsRefusal(NOT_PUT[put]))
    const [task] = await WordsTasks.read(db, [id])
    if (task === undefined || !(await tell(desk, task)))
      return Result.fail(wordsRefusal('wordsAway'))
    const answered = await ended(desk, id, until)
    telemetry.trace('words', 'words were asked', {
      call: asked.call,
      state: answered?.state ?? 'late',
      ms: Date.now() - now.getTime(),
    })
    if (answered?.state === 'answered') return Result.ok(answered.answer ?? '')
    if (answered !== null)
      telemetry.degraded('words', 'Runa gave words up', { call: asked.call, why: answered.answer })
    return Result.fail(wordsRefusal('wordsAway'))
  },
})

/** Who writes for this studio. */
export const wordsDependenciesOf = (env: StudioEnv): WordsDependencies => {
  const desk = deskOf(env)
  return {
    writer: desk === null ? null : writerAt(desk),
    mode: env.MODE ?? 'production',
    now: () => new Date(),
  }
}

/** The answer when nobody writes here: fixed words while developing, and a refusal anywhere else. */
const byNobody = <Answer>(mode: string, fixed: () => Answer): Result<Answer, WordsRefusal> => {
  if (mode === 'development') return Result.ok(fixed())
  telemetry.incident('words', 'nobody writes words for this studio', { mode })
  return Result.fail(wordsRefusal('wordsNotConfigured'))
}

const clamped = (characters: number): number => Math.min(characters, LONGEST_ANSWER)

/** The answer to a question of `uid`, who waits for it, or the refusal that stopped it. */
const ask = async <Answer>(
  { writer, mode, now }: WordsDependencies,
  uid: PlayerUid,
  { read, fixed, waitMs = WORDS_WAIT_MS, maxCharacters, ...question }: WordsQuestion<Answer>,
): Promise<Result<Answer, WordsRefusal>> => {
  if (writer === null) return byNobody(mode, fixed)
  const until = new Date(now().getTime() + waitMs)
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const written = await writer.write({
      uid,
      until,
      maxCharacters: clamped(maxCharacters),
      ...question,
    })
    if (!written.ok) return written
    const answer = read(written.value)
    if (answer.ok) return answer
    telemetry.degraded('words', 'words did not read', {
      call: question.call,
      attempt,
      why: answer.violation.message,
    })
  }
  return Result.fail(wordsRefusal('wordsUnreadable'))
}

/** A question that nobody waits for at a page; its `id` is the same each time it is ordered. */
export type OrderedWords = Omit<NewWordsTask, 'uid' | 'until'>

/**
 * Orders words for a step that comes back for them, all at once, so that Claude is asked for them in one go. What was
 * ordered before is ordered once. Answers how each stands.
 */
const order = async (
  env: StudioEnv,
  uid: string,
  ordered: readonly OrderedWords[],
): Promise<Result<readonly WordsTask[], WordsRefusal>> => {
  const desk = deskOf(env)
  if (desk === null) return Result.fail(wordsRefusal('wordsNotConfigured'))
  const { db } = desk
  const ids = ordered.map(({ id }) => id)
  const known = new Set((await WordsTasks.read(db, ids)).map(({ id }) => id))
  const missing = ordered.filter(({ id }) => !known.has(id))
  for (const one of missing) {
    const task = { ...one, uid, until: null, maxCharacters: clamped(one.maxCharacters) }
    const put = await WordsTasks.put(db, task, new Date())
    if (put !== 'put') return Result.fail(wordsRefusal(NOT_PUT[put]))
  }
  if (missing.length > 0) {
    const fresh = await WordsTasks.read(
      db,
      missing.map(({ id }) => id),
    )
    await Promise.all(fresh.map((task) => tell(desk, task)))
  }
  return Result.ok(await WordsTasks.read(db, ids))
}

/** How many tasks the clock tells of again in one go. */
const RETOLD_MOST = 20

/** Tells Runa of what her relay did not take before. */
const tellAgain = async (env: StudioEnv, now: Date): Promise<void> => {
  const desk = deskOf(env)
  if (desk === null) return
  for (const task of await WordsTasks.untold(desk.db, now, RETOLD_MOST))
    if (!(await tell(desk, task))) return
}

export const AskWords = { ask, order, byNobody, tellAgain } as const
