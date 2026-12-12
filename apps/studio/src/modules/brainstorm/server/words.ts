/**
 * Writing Brainstorming's words (docs/specs/015-studio/brainstorming.md, Words; blueprint A8):
 * the rate and budget checks, then up to three attempts (the first model twice, then the second),
 * each raced against a timeout and recorded with the neurons it spent; the first answer that reads
 * wins. A local studio with no model writes fixed words; any other studio with none refuses.
 */

import {
  ANGLES_PER_CALL,
  DAILY_NEURON_BUDGET,
  DIRECTIONS_PER_SET,
  IDEAS_PER_DIRECTION,
  PICTURES_PER_LENS,
  SECOND_TEXT_MODEL,
  TAKES_PER_ANGLE,
  TEXT_MODEL,
  WORD_CALLS_PER_MINUTE,
  WORDS_MAX_TOKENS,
  WORDS_TIMEOUT_MS,
} from '../../../shared/brainstorm/limits'
import {
  systemPrompt,
  userPrompt,
  type WordsContext,
  type WordsRequest,
} from '../../../shared/brainstorm/prompts'
import { REFUSAL_SENTENCES } from '../../../shared/brainstorm/refusals'
import { readWordsAnswer, usageOf, type WordsAnswer } from '../../../shared/brainstorm/wordsAnswer'
import {
  CalendarDate,
  messageOf,
  type PlayerUid,
  Result,
  MINUTE_MS,
  withTimeout,
  inclusiveRange,
} from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { DIRECTION_ORDER } from '../../../shared/types/brainstorm'
import type { WordCallRepository } from './wordCallRepository'
import type { WordsModel, WordsModelId } from './wordsModel'

/** Varied directions and pictures each time a query is asked. */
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

const refusal = (code: WordsRefusalCode): WordsRefusal => ({
  code,
  message: REFUSAL_SENTENCES[code],
})

/** The takes of a fixed angle, numbered from one. */
const FIXED_TAKES = inclusiveRange(1, TAKES_PER_ANGLE)

/** Fixed words that quote the query: a local studio's, which spend no budget and call nothing. */
const fixed = (request: WordsRequest, context: WordsContext): WordsAnswer => {
  const query = context.query
  if (request.call === 'directions') {
    const titles = ['Wider', 'Step back', 'Deeper', 'Closer']
    return {
      call: 'directions',
      directions: DIRECTION_ORDER.slice(0, DIRECTIONS_PER_SET).map((kind, index) => ({
        kind,
        title: `${titles[index] ?? 'Next'}: ${query}`.slice(0, 60),
        query: `${titles[index] ?? 'Next'} view of: ${query}`.slice(0, 200),
      })),
    }
  }
  if (request.call === 'angles')
    return {
      call: 'angles',
      angles: Array.from({ length: ANGLES_PER_CALL }, (_, index) => {
        const name = `Way ${request.taken.length + index + 1}`
        return {
          name,
          prompts: FIXED_TAKES.map((take) =>
            `A simple scene, take ${take} of ${name}, answering: ${query}`.slice(0, 400),
          ),
        }
      }),
    }
  if (request.call === 'pictures')
    return {
      call: 'pictures',
      pictures: Array.from({ length: PICTURES_PER_LENS }, (_, index) => ({
        direction: `${request.lens === 'wide' ? 'Wide' : 'Deep'} way ${index + 1}`,
        prompt: `A simple scene, solution ${index + 1} to: ${query}`.slice(0, 400),
      })),
    }
  return {
    call: 'ideas',
    ideas: Array.from({ length: IDEAS_PER_DIRECTION }, (_, index) => ({
      title: `Idea ${index + 1}`,
      body: `An idea for ${request.direction}. It answers: ${query}.`.slice(0, 600),
      picture: `A simple scene showing idea ${index + 1}`,
    })),
  }
}

/** One attempt: the model's answer read for the call, recorded with what it spent. */
const attempt = async (
  dependencies: WordsDependencies & { readonly model: WordsModel },
  uid: PlayerUid,
  request: WordsRequest,
  context: WordsContext,
  model: WordsModelId,
  index: number,
): Promise<WordsAnswer | null> => {
  const started = dependencies.now().getTime()
  let answer: unknown = null
  let reason: string | null = null
  try {
    answer = await withTimeout(
      dependencies.model.run(model, {
        messages: [
          { role: 'system', content: systemPrompt(model === TEXT_MODEL) },
          { role: 'user', content: userPrompt(request, context) },
        ],
        max_tokens: WORDS_MAX_TOKENS[request.call],
        temperature: TEMPERATURE,
      }),
      dependencies.timeoutMs ?? WORDS_TIMEOUT_MS,
      model,
    )
  } catch (error) {
    reason = messageOf(error)
  }
  const read = reason === null ? readWordsAnswer(request, answer) : null
  if (read !== null && !read.ok) reason = read.violation.message
  const ms = dependencies.now().getTime() - started
  const usage = usageOf(answer)
  const ok = read?.ok === true
  const now = dependencies.now()
  await dependencies.calls.recordWordCall({
    id: dependencies.newId(),
    uid,
    day: CalendarDate.fromEpochMs(now.getTime()),
    call: request.call,
    model,
    ok,
    neurons: usage.neurons,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    ms,
    createdAt: now.toISOString(),
  })
  telemetry.trace('brainstorm', 'words written', {
    call: request.call,
    model,
    ms,
    neurons: usage.neurons,
    ok,
    attempt: index + 1,
  })
  if (read?.ok === true) return read.value
  telemetry.degraded('brainstorm', 'words did not read', {
    call: request.call,
    model,
    reason: reason ?? 'unread',
  })
  return null
}

/** Whether a words call may be made: the refusal that stops it, or null. */
export type WordsAdmission = WordsRefusal | null

export const Words = {
  fixed,

  /**
   * Whether `uid` may call the model now: its calls in the last minute and the day's neurons,
   * read together. A studio with no model calls nothing, so it is admitted without a read.
   */
  admit: async (dependencies: WordsDependencies, uid: PlayerUid): Promise<WordsAdmission> => {
    if (dependencies.model === null) return null
    const now = dependencies.now()
    const [recent, spent] = await Promise.all([
      dependencies.calls.callsSince(uid, new Date(now.getTime() - MINUTE_MS).toISOString()),
      dependencies.calls.spentNeurons(CalendarDate.fromEpochMs(now.getTime())),
    ])
    if (recent >= WORD_CALLS_PER_MINUTE) return refusal('wordsTooFast')
    if (spent >= DAILY_NEURON_BUDGET) return refusal('wordsBudgetSpent')
    return null
  },

  /**
   * Write a call's words for `uid`, or the refusal that stopped them. `admission` is what
   * `Words.admit` answered, read while the part was being claimed.
   */
  write: async (
    dependencies: WordsDependencies,
    uid: PlayerUid,
    request: WordsRequest,
    context: WordsContext,
    admission: WordsAdmission,
  ): Promise<Result<WordsAnswer, WordsRefusal>> => {
    const { model } = dependencies
    if (model === null) {
      if (dependencies.mode === 'development') return Result.ok(fixed(request, context))
      telemetry.incident('brainstorm', 'refused', {
        code: 'wordsNotConfigured',
        mode: dependencies.mode,
      })
      return Result.fail(refusal('wordsNotConfigured'))
    }
    if (admission !== null) return Result.fail(admission)
    for (const [index, each] of ATTEMPTS.entries()) {
      const answer = await attempt({ ...dependencies, model }, uid, request, context, each, index)
      if (answer !== null) return Result.ok(answer)
    }
    return Result.fail(refusal('wordsUnreadable'))
  },
} as const
