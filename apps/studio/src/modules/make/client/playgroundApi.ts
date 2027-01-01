// The Playground's calls from the app (Make): the member's thread of pictures, the modes
// that can run, edits by shape, drawings and 3D models.
import { callDecoded, jsonBody } from '../../../client/api'
import { telemetry } from '../../../shared/telemetry'
import type { EditOperation, EditShape } from '../../../shared/types/editShape'
import type { ParameterValues } from '../../../shared/types/modelParameters'
import { Pace } from '../../../shared/types/pace'
import { MakeModes, PlaygroundAnswer } from '../../../shared/types/playground'
import { generationApi } from '../../generation/client/generationApi'

const BASE = '/playground'

/** How many of the newest pictures Make reads: room for a dozen works, a thread holds thousands. */
const NEWEST_READ = 60

/** The newest works of the member's thread, with whatever is not done and the work of the picture `chosenId` names. */
export const loadThread = async (chosenId?: string) => {
  const part = new URLSearchParams({
    newest: String(NEWEST_READ),
    ...(chosenId === undefined ? {} : { with: chosenId }),
  })
  const result = await callDecoded(`${BASE}/images?${part}`, PlaygroundAnswer.images)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.images
}

export const loadModes = async () => {
  const result = await callDecoded(`${BASE}/modes`, MakeModes.decode)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}

export const loadMeshes = async () => {
  const result = await callDecoded(`${BASE}/meshes`, PlaygroundAnswer.meshes)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.meshes
}

export const loadMeshModels = async () => {
  const result = await callDecoded(`${BASE}/meshes/models`, PlaygroundAnswer.meshModels)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.models
}

export const loadDrawings = async () => {
  const result = await callDecoded(`${BASE}/svgs`, PlaygroundAnswer.svgs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.svgs
}

/** How fast the machines run `models` now; nothing when it cannot be read, as the page does without. */
export const loadPace = async (models: ReadonlyArray<string>): Promise<Pace | undefined> => {
  const asked = new URLSearchParams(models.map((model) => ['model', model]))
  const result = await callDecoded(`${BASE}/pace?${asked}`, Pace.decode)
  if (result.ok) return result.value
  telemetry.degraded('client', 'the pace could not be read; Make says no usual time', {
    reason: result.error.error,
  })
  return undefined
}

/** A run's parameters as its request carries them: none when none are asked, so the model's defaults apply. */
const askedParameters = (parameters: ParameterValues) =>
  Object.keys(parameters).length > 0 ? { parameters } : {}

const form = (fields: Readonly<Record<string, Blob | string>>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return body
}

export const playgroundApi = {
  /** A new picture from words, with the model's parameters asked (none: its defaults). */
  generate: (prompt: string, parameters: ParameterValues = {}) =>
    callDecoded(`${BASE}/images/generate`, PlaygroundAnswer.image, {
      method: 'POST',
      ...jsonBody({ prompt, size: 'landscape', ...askedParameters(parameters) }),
    }),
  /** The next version of a picture, changed as the words say. */
  iterate: (imageId: string, prompt: string, parameters: ParameterValues = {}) =>
    callDecoded(`${BASE}/images/${imageId}/iterate`, PlaygroundAnswer.image, {
      method: 'POST',
      ...jsonBody({ prompt, ...askedParameters(parameters) }),
    }),
  /** Ask a failed hosted picture of its provider once more, at its price. */
  askAgain: (imageId: string) =>
    callDecoded(`${BASE}/images/${imageId}/again`, PlaygroundAnswer.image, { method: 'POST' }),
  /** Run a failed run of a team machine again, as it was asked: a picture, a drawing or a 3D model. */
  runAgain: (runId: string) => generationApi.retry(runId),
  upload: async (file: File) =>
    callDecoded(`${BASE}/images`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({ file }),
    }),
  /** Edit a shape of a picture: `remove` takes the thing away, `change` changes it. */
  edit: (
    imageId: string,
    edit: {
      readonly prompt: string
      readonly role: EditOperation
      readonly shape: EditShape
      readonly parameters?: ParameterValues
    },
    mask: Blob,
  ) =>
    callDecoded(`${BASE}/images/${imageId}/edit`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({
        mask,
        edit: JSON.stringify({
          prompt: edit.prompt,
          role: edit.role,
          shape: edit.shape,
          ...askedParameters(edit.parameters ?? {}),
        }),
      }),
    }),
  /** Store a landed edit's composite; the edit is then done. */
  composite: (imageId: string, picture: Blob) =>
    callDecoded(`${BASE}/images/${imageId}/composite`, PlaygroundAnswer.image, {
      method: 'POST',
      body: form({ file: picture }),
    }),
  /** Turn a picture into a 3D model with `modelId`, its parameters asked (none: its defaults). */
  create3d: (picture: Blob, modelId: string, parameters: ParameterValues = {}) =>
    callDecoded(`${BASE}/meshes`, PlaygroundAnswer.mesh, {
      method: 'POST',
      body: form({
        file: picture,
        modelId,
        ...(Object.keys(parameters).length > 0 ? { parameters: JSON.stringify(parameters) } : {}),
      }),
    }),
  /** Turn a picture into a drawing. */
  draw: (picture: Blob) =>
    callDecoded(`${BASE}/svgs`, PlaygroundAnswer.svg, {
      method: 'POST',
      body: form({ file: picture }),
    }),
} as const

export type PlaygroundApi = typeof playgroundApi
