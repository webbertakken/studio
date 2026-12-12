// The Playground's calls from the app (Make and Home): the member's thread of pictures, the modes
// that can run, edits by shape and drawings.
import { callDecoded, jsonBody } from '../../../client/api'
import type { EditOperation, EditShape } from '../../../shared/types/editShape'
import { MakeModes, PlaygroundAnswer } from '../../../shared/types/playground'

const BASE = '/playground'

export const loadThread = async () => {
  const result = await callDecoded(`${BASE}/images`, PlaygroundAnswer.images)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.images
}

export const loadModes = async () => {
  const result = await callDecoded(`${BASE}/modes`, MakeModes.decode)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}

export const loadDrawings = async () => {
  const result = await callDecoded(`${BASE}/svgs`, PlaygroundAnswer.svgs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.svgs
}

const form = (fields: Readonly<Record<string, Blob | string>>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return body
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
  upload: async (file: File) =>
    callDecoded(`${BASE}/images`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({ file }),
    }),
  /** Edit a shape of a picture: `remove` takes the thing away, `change` changes it. */
  edit: (
    imageId: string,
    edit: { readonly prompt: string; readonly role: EditOperation; readonly shape: EditShape },
    mask: Blob,
  ) =>
    callDecoded(`${BASE}/images/${imageId}/edit`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({ mask, edit: JSON.stringify(edit) }),
    }),
  /** Store a landed edit's composite; the edit is then done. */
  composite: (imageId: string, picture: Blob) =>
    callDecoded(`${BASE}/images/${imageId}/composite`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({ file: picture }),
    }),
  /** Turn a picture into a drawing. */
  draw: (picture: Blob) =>
    callDecoded(`${BASE}/svgs`, PlaygroundAnswer.svg, {
      method: 'POST',
      body: form({ file: picture }),
    }),
} as const

export type PlaygroundApi = typeof playgroundApi
