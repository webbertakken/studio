// The Playground's calls from the app (Make and Home): the member's thread of pictures.
import { callDecoded, jsonBody } from '../../../client/api'
import { PlaygroundAnswer } from '../../../shared/types/playground'

const BASE = '/playground'

export const loadThread = async () => {
  const result = await callDecoded(`${BASE}/images`, PlaygroundAnswer.images)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.images
}

export const playgroundApi = {
  generate: (prompt: string) =>
    callDecoded(`${BASE}/images/generate`, PlaygroundAnswer.image, {
      method: 'POST',
      ...jsonBody({ prompt, size: 'landscape' }),
    }),
  iterate: (imageId: string, prompt: string) =>
    callDecoded(`${BASE}/images/${imageId}/iterate`, PlaygroundAnswer.image, {
      method: 'POST',
      ...jsonBody({ prompt }),
    }),
  upload: async (file: File) => {
    const form = new FormData()
    form.set('file', file)
    return callDecoded(`${BASE}/images`, PlaygroundAnswer.image, { method: 'POST', body: form })
  },
} as const

export type PlaygroundApi = typeof playgroundApi
