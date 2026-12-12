import { describe, expect, it } from 'vitest'
import { isTextOnlyLlmModel, isTextOnlyLlmTask, TextLlmForbidden } from './languageModels'

// docs/specs/015-studio/models-and-profiles.md, "Language models": text-only LLMs are forbidden in
// the studio for now; vision-language models are allowed.
describe('isTextOnlyLlmTask', () => {
  it('holds for an llm task with no image', () => {
    expect(isTextOnlyLlmTask({ kind: 'llm', messages: [] })).toBe(true)
    expect(isTextOnlyLlmTask({ kind: 'llm', messages: [], images: [] })).toBe(true)
  })

  it('does not hold for an llm task that reads an image', () => {
    expect(isTextOnlyLlmTask({ kind: 'llm', messages: [], images: ['https://x/a.webp'] })).toBe(
      false,
    )
  })

  it('does not hold for any other kind', () => {
    expect(isTextOnlyLlmTask({ kind: 'audio_tts', text: 'hi' })).toBe(false)
  })
})

describe('isTextOnlyLlmModel', () => {
  it('holds for an llm model that does not read images', () => {
    expect(isTextOnlyLlmModel({ kind: 'llm', supportedFields: ['messages'] })).toBe(true)
  })

  it('does not hold for a vision-language model or another kind', () => {
    expect(isTextOnlyLlmModel({ kind: 'llm', supportedFields: ['messages', 'images'] })).toBe(false)
    expect(isTextOnlyLlmModel({ kind: 'image', supportedFields: ['prompt'] })).toBe(false)
  })
})

describe('TextLlmForbidden', () => {
  it('names the rule and where it is written', () => {
    const error = new TextLlmForbidden('job turn-1')
    expect(error.code).toBe('text_llm_forbidden')
    expect(error.message).toBe(
      'job turn-1: text-only language models are forbidden in the studio for now (models-and-profiles.md, "Language models")',
    )
  })
})
