/**
 * The Playground's pictures (docs/specs/015-studio/playground.md): one thread of iterations per
 * account. Shared by the Worker routes and the studio page.
 */

import { Codec, type Decoder } from '../kernel'
import { EditShape } from './editShape'
import { MODEL_ROLES, type ModelRole } from './modelRoles'

/** The project the Playground files its pictures under; the stored keys keep this value. */
export const PLAYGROUND_PROJECT_ID = '__prototype__'

export type PlaygroundOrigin = 'upload' | 'generate' | 'iterate' | 'edit'

export type PlaygroundImage = {
  readonly id: string
  /** The picture it was made from (an iterate or an edit); null for an upload or a generate. */
  readonly parentId: string | null
  readonly origin: PlaygroundOrigin
  /** The prompt or instruction it was made with. */
  readonly prompt: string | null
  readonly role: ModelRole | null
  readonly modelId: string | null
  readonly route: 'local' | 'hosted' | null
  /**
   * `landed`: an edit's run is done and its picture (the model's whole frame) waits to be clipped
   * to the shape and composited onto its parent by the page.
   */
  readonly status: 'pending' | 'landed' | 'done' | 'failed'
  readonly error: string | null
  /** Its asset folder, `<project>/<kind>/<name>`, once it has a picture: what review and deliveries name. */
  readonly asset: string | null
  /** Where its picture is served from (authenticated), once it has one. */
  readonly picturePath: string | null
  readonly width: number | null
  readonly height: number | null
  /** The listed price of its run, in micro-dollars; 0 for a local run or an upload. */
  readonly estimateMicroUsd: number
  /** The shape an edit was drawn with; null for anything else. */
  readonly shape: EditShape | null
  readonly createdAt: string
}

/** A model the 3D mode can run: an enabled registered model of kind `mesh`. */
export type PlaygroundMeshModel = {
  readonly id: string
  readonly displayName: string
}

/** One 3D run (docs/specs/015-studio/playground.md, "3D"): a picture turned into a GLB. */
export type PlaygroundMesh = {
  readonly id: string
  readonly modelId: string
  readonly status: 'pending' | 'done' | 'failed'
  readonly error: string | null
  /** Where its picture is served from (authenticated). */
  readonly picturePath: string
  /** Where its GLB is served from (authenticated), once it is done. */
  readonly modelPath: string | null
  readonly createdAt: string
  readonly settledAt: string | null
}

/** One SVG run (docs/specs/015-studio/playground.md, "SVG"): a picture redrawn as a passive SVG. */
export type PlaygroundSvg = {
  readonly id: string
  readonly modelId: string
  /** Its sampling temperature, 0 (greedy) to 1. */
  readonly temperature: number
  readonly status: 'pending' | 'done' | 'failed'
  readonly error: string | null
  /** Where its drawing is served from (authenticated, sandboxed), once it is done. */
  readonly drawingPath: string | null
  readonly createdAt: string
  readonly settledAt: string | null
}

const nullableString = Codec.nullable(Codec.string)
const nullableNumber = Codec.nullable(Codec.number)

const playgroundImage: Decoder<PlaygroundImage> = Codec.object({
  id: Codec.string,
  parentId: nullableString,
  origin: Codec.oneOf(['upload', 'generate', 'iterate', 'edit']),
  prompt: nullableString,
  role: Codec.nullable(Codec.oneOf(MODEL_ROLES)),
  modelId: nullableString,
  route: Codec.nullable(Codec.oneOf(['local', 'hosted'])),
  status: Codec.oneOf(['pending', 'landed', 'done', 'failed']),
  error: nullableString,
  asset: nullableString,
  picturePath: nullableString,
  width: nullableNumber,
  height: nullableNumber,
  estimateMicroUsd: Codec.number,
  shape: Codec.nullable(EditShape.decode),
  createdAt: Codec.string,
})

const playgroundMesh: Decoder<PlaygroundMesh> = Codec.object({
  id: Codec.string,
  modelId: Codec.string,
  status: Codec.oneOf(['pending', 'done', 'failed']),
  error: nullableString,
  picturePath: Codec.string,
  modelPath: nullableString,
  createdAt: Codec.string,
  settledAt: nullableString,
})

const playgroundSvg: Decoder<PlaygroundSvg> = Codec.object({
  id: Codec.string,
  modelId: Codec.string,
  temperature: Codec.number,
  status: Codec.oneOf(['pending', 'done', 'failed']),
  error: nullableString,
  drawingPath: nullableString,
  createdAt: Codec.string,
  settledAt: nullableString,
})

/** What the Playground routes answer, by what it carries. */
export const PlaygroundAnswer = {
  images: Codec.object({ images: Codec.array(playgroundImage) }),
  image: Codec.object({ image: playgroundImage }),
  meshModels: Codec.object({
    models: Codec.array(Codec.object({ id: Codec.string, displayName: Codec.string })),
  }),
  meshes: Codec.object({ meshes: Codec.array(playgroundMesh) }),
  mesh: Codec.object({ mesh: playgroundMesh }),
  svgs: Codec.object({ svgs: Codec.array(playgroundSvg) }),
  svg: Codec.object({ svg: playgroundSvg }),
} as const
