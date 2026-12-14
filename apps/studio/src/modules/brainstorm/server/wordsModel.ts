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
