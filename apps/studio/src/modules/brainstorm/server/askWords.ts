/**
 * Asking the studio's words model (docs/specs/008-brainstorm/brainstorming.md, Words): the rate and budget checks, then
 * up to three attempts (the first model twice, then the second), each raced against a timeout and recorded with the
 * neurons it spent; the first answer that reads wins. The account's free neurons are one sum, so every part of the
 * studio that asks here is counted in it.
 */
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
import type { WordCallRepository } from './wordCallRepository'
import type { WordsModel, WordsModelId } from './wordsModel'

/** Varied answers each time the same thing is asked. */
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

/** What is asked: by which name it is counted, its messages, how long its answer may be, and how that reads. */
export type WordsQuestion<Answer> = {
  readonly call: string
  readonly messages: Parameters<WordsModel['run']>[1]['messages']
  readonly maxTokens: number
  readonly read: (answer: unknown) => Result<Answer, { readonly message: string }>
  /** What a local studio answers, which has no model: it spends no budget and calls nothing. */
  readonly fixed: () => Answer
}

const refusal = (code: WordsRefusalCode): WordsRefusal => ({
  code,
  message: REFUSAL_SENTENCES[code],
})

/** One attempt: the model's answer read for the question, recorded with what it spent. */
const attempt = async <Answer>(
  dependencies: WordsDependencies & { readonly model: WordsModel },
  uid: PlayerUid,
  question: WordsQuestion<Answer>,
  index: number,
): Promise<Result<Answer, null>> => {
  const { call, messages, maxTokens } = question
  const model = ATTEMPTS[index] ?? SECOND_TEXT_MODEL
  const started = dependencies.now().getTime()
  let answer: unknown = null
  let reason: string | null = null
  try {
    answer = await withTimeout(
      dependencies.model.run(model, { messages, max_tokens: maxTokens, temperature: TEMPERATURE }),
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
    attempt: index + 1,
  })
  if (read?.ok === true) return Result.ok(read.value)
  telemetry.degraded('brainstorm', 'words did not read', {
    call,
    model,
    reason: reason ?? 'unread',
  })
  return Result.fail(null)
}

/**
 * Whether `uid` may call the model now: its calls in the last minute and the day's neurons, read together. A studio with
 * no model calls nothing, so it is admitted without a read.
 */
const admit = async (dependencies: WordsDependencies, uid: PlayerUid): Promise<WordsAdmission> => {
  if (dependencies.model === null) return null
  const now = dependencies.now()
  const [recent, spent] = await Promise.all([
    dependencies.calls.callsSince(uid, new Date(now.getTime() - MINUTE_MS).toISOString()),
    dependencies.calls.spentNeurons(CalendarDate.fromEpochMs(now.getTime())),
  ])
  if (recent >= WORD_CALLS_PER_MINUTE) return refusal('wordsTooFast')
  if (spent >= DAILY_NEURON_BUDGET) return refusal('wordsBudgetSpent')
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
  for (const index of ATTEMPTS.keys()) {
    const answer = await attempt({ ...dependencies, model }, uid, question, index)
    if (answer.ok) return answer
  }
  return Result.fail(refusal('wordsUnreadable'))
}

export const AskWords = { admit, ask } as const
