/**
 * Asking the studio's words model (docs/specs/008-brainstorm/brainstorming.md, Words): the rate and budget checks, then
 * up to three attempts (the first model twice, then the second), each raced against a timeout and recorded with the
 * neurons it spent; the first answer that reads wins. The account's free neurons are one sum, so every part of the
 * studio that asks a words model asks here: with `ask`, or, where it has an order of models of its own, with
 * `budgetSpent` and `attempt`.
 */
import { retryableD1 } from '../../../server/db/withD1Retry'
import {
  DAILY_NEURON_BUDGET,
  SECOND_TEXT_MODEL,
  TEXT_MODEL,
  WORD_CALLS_PER_MINUTE,
  WORDS_TIMEOUT_MS,
} from '../../../shared/brainstorm/limits'
import { REFUSAL_SENTENCES } from '../../../shared/brainstorm/refusals'
import { usageOf } from '../../../shared/brainstorm/wordsAnswer'
import {
  CalendarDate,
  messageOf,
  MINUTE_MS,
  type PlayerUid,
  Result,
  withTimeout,
} from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { WordCallRepository } from './wordCallRepository'
import { type WordsModel, type WordsModelId, wordsModelOf } from './wordsModel'

/** Varied answers each time the same thing is asked, unless the question says how varied. */
const TEMPERATURE = 0.9
/** The attempts, in order: the first model twice, then the second. */
const ATTEMPTS: ReadonlyArray<WordsModelId> = [TEXT_MODEL, TEXT_MODEL, SECOND_TEXT_MODEL]

type WordsRefusalCode =
  | 'wordsBudgetSpent'
  | 'wordsTooFast'
  | 'wordsUnreadable'
  | 'wordsNotConfigured'

export type WordsRefusal = { readonly code: WordsRefusalCode; readonly message: string }

/** Whether a words call may be made: the refusal that stops it, or null. */
export type WordsAdmission = WordsRefusal | null

export type WordsDependencies = {
  /** Workers AI, or null when the Worker has no AI binding. */
  readonly model: WordsModel | null
  /** The studio's `MODE`: `development` writes fixed words when there is no model. */
  readonly mode: string
  readonly calls: WordCallRepository
  readonly now: () => Date
  readonly newId: () => string
  /** How long one attempt may take; `WORDS_TIMEOUT_MS` unless a test shortens it. */
  readonly timeoutMs?: number
}

type Unread = { readonly message: string }

/** What is asked: by which name it is counted, its messages, how long its answer may be, and how that reads. */
type AttemptedQuestion<Answer> = {
  readonly call: string
  readonly messages: Parameters<WordsModel['run']>[1]['messages']
  readonly maxTokens: number
  readonly temperature?: number
  readonly read: (answer: unknown) => Result<Answer, Unread>
}

/** Which model an attempt asks, and the how manieth attempt it is, from 1. */
type Attempt = { readonly model: WordsModelId; readonly number: number }

export type WordsQuestion<Answer> = AttemptedQuestion<Answer> & {
  /** What a local studio answers, which has no model: it spends no budget and calls nothing. */
  readonly fixed: () => Answer
}

/** The words a request may ask for: the Worker's model, and the count of what it spends. */
export const wordsDependenciesOf = (env: {
  readonly AI?: Ai | undefined
  readonly MODE?: string | undefined
  readonly STUDIO_DB: D1Database
}): WordsDependencies => ({
  model: wordsModelOf(env),
  mode: env.MODE ?? 'production',
  calls: new WordCallRepository(retryableD1(env.STUDIO_DB)),
  now: () => new Date(),
  newId: () => crypto.randomUUID(),
})

const refusal = (code: WordsRefusalCode): WordsRefusal => ({
  code,
  message: REFUSAL_SENTENCES[code],
})

/** One attempt: the answer of a model read for the question, recorded with what it spent, or why it did not read. */
const attempt = async <Answer>(
  dependencies: WordsDependencies & { readonly model: WordsModel },
  uid: PlayerUid,
  question: AttemptedQuestion<Answer>,
  { model, number }: Attempt,
): Promise<Result<Answer, Unread>> => {
  const { call, messages, maxTokens, temperature = TEMPERATURE } = question
  const started = dependencies.now().getTime()
  let answer: unknown = null
  let reason: string | null = null
  try {
    answer = await withTimeout(
      dependencies.model.run(model, { messages, max_tokens: maxTokens, temperature }),
      dependencies.timeoutMs ?? WORDS_TIMEOUT_MS,
      model,
    )
  } catch (error) {
    reason = messageOf(error)
  }
  const read = reason === null ? question.read(answer) : null
  if (read !== null && !read.ok) reason = read.violation.message
  const ms = dependencies.now().getTime() - started
  const usage = usageOf(answer)
  const ok = read?.ok === true
  const now = dependencies.now()
  await dependencies.calls.recordWordCall({
    id: dependencies.newId(),
    uid,
    day: CalendarDate.fromEpochMs(now.getTime()),
    call,
    model,
    ok,
    neurons: usage.neurons,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    ms,
    createdAt: now.toISOString(),
  })
  telemetry.trace('brainstorm', 'words written', {
    call,
    model,
    ms,
    neurons: usage.neurons,
    ok,
    attempt: number,
  })
  if (read?.ok === true) return Result.ok(read.value)
  const message = reason ?? 'unread'
  telemetry.degraded('brainstorm', 'words did not read', { call, model, reason: message })
  return Result.fail({ message })
}

/** Whether the free neurons of the day are spent, by every part of the studio together. */
const budgetSpent = async ({ calls, now }: WordsDependencies): Promise<boolean> =>
  (await calls.spentNeurons(CalendarDate.fromEpochMs(now().getTime()))) >= DAILY_NEURON_BUDGET

/**
 * Whether `uid` may call the model now: its calls in the last minute and the day's neurons, read together. A studio with
 * no model calls nothing, so it is admitted without a read.
 */
const admit = async (dependencies: WordsDependencies, uid: PlayerUid): Promise<WordsAdmission> => {
  if (dependencies.model === null) return null
  const minuteAgo = new Date(dependencies.now().getTime() - MINUTE_MS)
  const [recent, spent] = await Promise.all([
    dependencies.calls.callsSince(uid, minuteAgo.toISOString()),
    budgetSpent(dependencies),
  ])
  if (recent >= WORD_CALLS_PER_MINUTE) return refusal('wordsTooFast')
  if (spent) return refusal('wordsBudgetSpent')
  return null
}

/** The answer to a question of `uid`, or the refusal that stopped it. `admission` is what `admit` answered. */
const ask = async <Answer>(
  dependencies: WordsDependencies,
  uid: PlayerUid,
  question: WordsQuestion<Answer>,
  admission: WordsAdmission,
): Promise<Result<Answer, WordsRefusal>> => {
  const { model } = dependencies
  if (model === null) {
    if (dependencies.mode === 'development') return Result.ok(question.fixed())
    telemetry.incident('brainstorm', 'refused', {
      code: 'wordsNotConfigured',
      mode: dependencies.mode,
    })
    return Result.fail(refusal('wordsNotConfigured'))
  }
  if (admission !== null) return Result.fail(admission)
  for (const [index, id] of ATTEMPTS.entries()) {
    const asked = { model: id, number: index + 1 }
    const answer = await attempt({ ...dependencies, model }, uid, question, asked)
    if (answer.ok) return answer
  }
  return Result.fail(refusal('wordsUnreadable'))
}

export const AskWords = { admit, ask, attempt, budgetSpent } as const
