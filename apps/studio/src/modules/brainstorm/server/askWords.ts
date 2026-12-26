/**
 * Asking the studio's words model (docs/specs/008-brainstorm/brainstorming.md, Words): up to three attempts (the first
 * model twice, then the second), each written down under the rate and the budget before it goes out, raced against a
 * timeout and set right with the neurons it spent; the first answer that reads wins. The account's free neurons are one
 * sum, so every part of the studio that asks a words model asks here: with `ask`, or, where it has an order of models
 * of its own, with `attempt`.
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
  TimeoutError,
  withTimeout,
} from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { WordCallRepository } from './wordCallRepository'
import { mostNeuronsOf, type WordsModel, type WordsModelId, wordsModelOf } from './wordsModel'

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

/** Why an answer does not read. */
type Unread = { readonly message: string }

/** Why an attempt gave no answer; `refusal` when it was not made, and no other may be. */
type Missed = Unread & { readonly refusal?: WordsRefusal }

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

const REFUSAL_OF = { tooFast: 'wordsTooFast', budgetSpent: 'wordsBudgetSpent' } as const

/**
 * One attempt: the answer of a model read for the question, or why there is none. The call is written down with the most
 * it can spend before it goes out, and set right after it. One that ran out of time, or did not say what it spent, keeps
 * the most.
 */
const attempt = async <Answer>(
  dependencies: WordsDependencies & { readonly model: WordsModel },
  uid: PlayerUid,
  question: AttemptedQuestion<Answer>,
  { model, number }: Attempt,
): Promise<Result<Answer, Missed>> => {
  const { call, messages, maxTokens, temperature = TEMPERATURE } = question
  const input = { messages, max_tokens: maxTokens, temperature }
  const id = dependencies.newId()
  const start = dependencies.now()
  const started = start.getTime()
  const most = mostNeuronsOf(model, input)
  const admission = await dependencies.calls.reserve(
    {
      id,
      uid,
      day: CalendarDate.fromEpochMs(started),
      call,
      model,
      neurons: most,
      createdAt: start.toISOString(),
    },
    {
      dayNeurons: DAILY_NEURON_BUDGET,
      calls: WORD_CALLS_PER_MINUTE,
      since: new Date(started - MINUTE_MS).toISOString(),
    },
  )
  if (admission !== 'reserved') {
    const stopped = refusal(REFUSAL_OF[admission])
    telemetry.trace('brainstorm', 'words not asked', { call, model, code: stopped.code })
    return Result.fail({ message: stopped.message, refusal: stopped })
  }
  let answer: unknown = null
  let reason: string | null = null
  let spent = most
  try {
    answer = await withTimeout(
      dependencies.model.run(model, input),
      dependencies.timeoutMs ?? WORDS_TIMEOUT_MS,
      model,
    )
  } catch (error) {
    reason = messageOf(error)
    if (!(error instanceof TimeoutError)) spent = 0
  }
  const read = reason === null ? question.read(answer) : null
  if (read !== null && !read.ok) reason = read.violation.message
  const ms = dependencies.now().getTime() - started
  const usage = usageOf(answer)
  const neurons = usage.neurons > 0 ? usage.neurons : spent
  const ok = read?.ok === true
  await dependencies.calls.settle(id, {
    ok,
    neurons,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    ms,
  })
  telemetry.trace('brainstorm', 'words written', {
    call,
    model,
    ms,
    neurons,
    ok,
    attempt: number,
  })
  if (read?.ok === true) return Result.ok(read.value)
  const message = reason ?? 'unread'
  telemetry.degraded('brainstorm', 'words did not read', { call, model, reason: message })
  return Result.fail({ message })
}

/** The answer to a question of `uid`, or the refusal that stopped it. */
const ask = async <Answer>(
  dependencies: WordsDependencies,
  uid: PlayerUid,
  question: WordsQuestion<Answer>,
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
  for (const [index, id] of ATTEMPTS.entries()) {
    const asked = { model: id, number: index + 1 }
    const answer = await attempt({ ...dependencies, model }, uid, question, asked)
    if (answer.ok) return answer
    if (answer.violation.refusal) return Result.fail(answer.violation.refusal)
  }
  return Result.fail(refusal('wordsUnreadable'))
}

export const AskWords = { ask, attempt } as const
