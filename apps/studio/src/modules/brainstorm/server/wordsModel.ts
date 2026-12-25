/**
 * The port to the model that writes Brainstorming's words (docs/specs/015-studio/brainstorming.md,
 * Words): Workers AI through the studio Worker's AI binding, bound in production and preview
 * only. Tests give `Words` a fake model; a local studio has none and writes fixed words.
 */
import type { SECOND_TEXT_MODEL, TEXT_MODEL } from '../../../shared/brainstorm/limits'
import type { SongWordsModelId } from '../../../shared/music/songWords'

/** The models Brainstorming asks, first and second. */
export type WordsModelId = typeof TEXT_MODEL | typeof SECOND_TEXT_MODEL | SongWordsModelId

type WordsInput = {
  readonly messages: ReadonlyArray<{ readonly role: 'system' | 'user'; readonly content: string }>
  readonly max_tokens: number
  readonly temperature: number
}

/** The neurons a million tokens cost, read and written (developers.cloudflare.com/workers-ai/platform/pricing). */
const NEURONS_PER_MILLION: Readonly<
  Record<WordsModelId, { readonly read: number; readonly written: number }>
> = {
  '@cf/mistralai/mistral-small-3.1-24b-instruct': { read: 31_876, written: 50_488 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { read: 26_668, written: 204_805 },
}

/** The fewest characters a token of ordinary words stands for. */
const CHARACTERS_PER_TOKEN = 2

/** The most neurons a call can spend: every word of the question, and the longest answer. */
export const mostNeuronsOf = (model: WordsModelId, input: WordsInput): number => {
  const { read, written } = NEURONS_PER_MILLION[model]
  const characters = input.messages.reduce((sum, { content }) => sum + content.length, 0)
  return Math.ceil(
    ((characters / CHARACTERS_PER_TOKEN) * read + input.max_tokens * written) / 1_000_000,
  )
}

export type WordsModel = {
  readonly run: (model: WordsModelId, input: WordsInput) => Promise<unknown>
}

/** The words model of a Worker's bindings, or null when it has no AI binding. */
export const wordsModelOf = (env: { readonly AI?: Ai | undefined }): WordsModel | null => {
  const ai = env.AI
  if (ai === undefined) return null
  return {
    run: (model, input) =>
      ai.run(model, {
        messages: input.messages.map((message) => ({ ...message })),
        max_tokens: input.max_tokens,
        temperature: input.temperature,
      }),
  }
}
