/**
 * The Brainstorming words bench (README.md): one Workers AI call with the studio's own prompts
 * (`src/shared/brainstorm/prompts.ts`), read by the studio's own reader, answered as JSON with its
 * milliseconds, its neurons and whether it read. `run.ts` drives it.
 */

import {
  SECOND_TEXT_MODEL,
  TEXT_MODEL,
  WORDS_MAX_TOKENS,
} from '../../../src/shared/brainstorm/limits'
import {
  SYSTEM_PROMPT,
  userPrompt,
  type WordsContext,
  type WordsRequest,
} from '../../../src/shared/brainstorm/prompts'
import { readWordsAnswer, textOf, usageOf } from '../../../src/shared/brainstorm/wordsAnswer'
import { messageOf } from '../../../src/shared/kernel'

type Env = { readonly AI: Ai }

/**
 * The models a candidate run may name besides `first` and `second` (README.md), measured on 2026-12-14 when Qwen3 30B
 * was deprecated: `noThink=1` turns thinking off for the two that think (Gemma 4, GLM 4.7 Flash).
 */
const CANDIDATES = [
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/zai-org/glm-4.7-flash',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/ibm-granite/granite-4.0-h-micro',
] as const satisfies ReadonlyArray<keyof AiModels>

const requestOf = (url: URL): WordsRequest => {
  const call = url.searchParams.get('call')
  if (call === 'pictures')
    return { call, lens: url.searchParams.get('lens') === 'deep' ? 'deep' : 'wide' }
  if (call === 'ideas')
    return { call, direction: url.searchParams.get('direction') ?? 'What do people miss most?' }
  if (call === 'angles') return { call, taken: url.searchParams.getAll('taken') }
  return { call: 'directions' }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const asked = url.searchParams.get('model') ?? 'first'
    const model =
      asked === 'first'
        ? TEXT_MODEL
        : asked === 'second'
          ? SECOND_TEXT_MODEL
          : CANDIDATES.find((candidate) => candidate === asked)
    if (model === undefined)
      return Response.json(
        { error: `model is first, second or one of ${CANDIDATES.join(', ')}` },
        { status: 400 },
      )
    const noThink = url.searchParams.get('noThink') === '1'
    const query =
      url.searchParams.get('q') ?? 'How can a small town make its high street lively again?'
    const trail = url.searchParams.getAll('trail')
    const context: WordsContext = { root: url.searchParams.get('root') ?? query, trail, query }
    const words = requestOf(url)
    const started = Date.now()
    try {
      const answer = await env.AI.run(model, {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt(words, context) },
        ],
        max_tokens: WORDS_MAX_TOKENS[words.call],
        temperature: 0.9,
        ...(noThink ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      })
      const read = readWordsAnswer(words, answer)
      return Response.json({
        model,
        call: words.call,
        ms: Date.now() - started,
        ok: read.ok,
        reason: read.ok ? null : read.violation.message,
        usage: usageOf(answer),
        value: read.ok ? read.value : null,
        text: read.ok ? null : textOf(answer),
      })
    } catch (error) {
      return Response.json({
        model,
        call: words.call,
        ms: Date.now() - started,
        ok: false,
        reason: messageOf(error),
        usage: null,
        value: null,
      })
    }
  },
}
