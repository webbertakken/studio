/**
 * Text-only language models are forbidden in the studio for now; vision-language models are allowed
 * (docs/specs/015-studio/models-and-profiles.md, "Language models"). An `llm` job must read at least
 * one image, and an `llm` model must declare the `images` capability.
 */
import type { WorkerTaskPayload } from './worker'

/** An `llm` task that reads no image: text-only work, which the studio refuses. */
export const isTextOnlyLlmTask = (task: WorkerTaskPayload): boolean =>
  task.kind === 'llm' && (task.images ?? []).length === 0

/** An `llm` model that cannot read images: a text-only model, which the studio refuses. */
export const isTextOnlyLlmModel = (model: {
  readonly kind: string
  readonly supportedFields: ReadonlyArray<string>
}): boolean => model.kind === 'llm' && !model.supportedFields.includes('images')

/** A text-only language model job or model the studio refused. */
export class TextLlmForbidden extends Error {
  readonly code = 'text_llm_forbidden'

  constructor(subject: string) {
    super(
      `${subject}: text-only language models are forbidden in the studio for now (models-and-profiles.md, "Language models")`,
    )
    this.name = 'TextLlmForbidden'
  }
}
