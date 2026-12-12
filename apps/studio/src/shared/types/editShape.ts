/**
 * A shape drawn on a picture for an edit by shape (scope.md, Make): the outline, and the change to make
 * inside it. The wire and stored shape equal minis' red-pen instruction, so stored playground edits read
 * the same after the move (DECISIONS.md, the studio split).
 */
import { Codec, type Decoder } from '../kernel'

export type EditShapeKind = 'circle' | 'rect' | 'freehand'

/** What a shape does to its object: erase it, or change it. */
export type EditOperation = 'remove' | 'change'

/** Which of a pair of output pictures the shape is removed from; a single edit uses `left`. */
export type EditSide = 'left' | 'right'

export type EditLayerStatus = 'empty' | 'queued' | 'running' | 'ready' | 'stale' | 'failed'

type Point = { readonly x: number; readonly y: number }

export type EditShape = {
  readonly id: string
  readonly kind: EditShapeKind
  /** The bounding box, normalised in [0, 1]. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** Freehand polyline vertices, normalised in [0, 1]; only for `freehand`. */
  readonly points?: ReadonlyArray<Point>
  readonly side: EditSide
  /** What is removed or what it becomes, in words; a change needs it. */
  readonly prompt: string
  /** `remove` (the default) erases the object; `change` changes it as `prompt` says. */
  readonly operation?: EditOperation
  /** The outline actually erased when it reaches past the drawn object (a shadow, a glow). */
  readonly removal?: { readonly points: ReadonlyArray<Point> }
  /** Also grow the removal over the object's glow or tint. */
  readonly glow?: boolean
  readonly status?: EditLayerStatus
  readonly patchPath?: string | null
  readonly jobId?: string | null
}

const KINDS = ['circle', 'rect', 'freehand'] as const satisfies readonly EditShapeKind[]
const SIDES = ['left', 'right'] as const satisfies readonly EditSide[]
const OPERATIONS = ['remove', 'change'] as const satisfies readonly EditOperation[]
const STATUSES = [
  'empty',
  'queued',
  'running',
  'ready',
  'stale',
  'failed',
] as const satisfies readonly EditLayerStatus[]

const decodePoint = Codec.object({ x: Codec.number, y: Codec.number })

const decode: Decoder<EditShape> = Codec.object({
  id: Codec.string,
  kind: Codec.oneOf(KINDS),
  x: Codec.number,
  y: Codec.number,
  width: Codec.number,
  height: Codec.number,
  points: Codec.optional(Codec.array(decodePoint)),
  side: Codec.oneOf(SIDES),
  prompt: Codec.string,
  operation: Codec.optional(Codec.oneOf(OPERATIONS)),
  removal: Codec.optional(Codec.object({ points: Codec.array(decodePoint) })),
  glow: Codec.optional(Codec.boolean),
  status: Codec.optional(Codec.oneOf(STATUSES)),
  patchPath: Codec.optional(Codec.nullable(Codec.string)),
  jobId: Codec.optional(Codec.nullable(Codec.string)),
})

export const EditShape = {
  decode,
  /** What a shape does: `remove` unless it says `change`. */
  operationOf: (shape: EditShape): EditOperation => shape.operation ?? 'remove',
  /** The shape as a closed ring: a freehand line as drawn, else the ellipse in its box. */
  outline: (shape: EditShape): ReadonlyArray<Point> =>
    shape.kind === 'freehand' && shape.points && shape.points.length >= 2
      ? shape.points
      : ellipsePoints(shape),
  /**
   * The shape the mask and compositor erase: the removal outline (a freehand shape with its own box)
   * when the region grows past the drawn object, else the drawn shape itself.
   */
  removalShape: (shape: EditShape): EditShape => {
    const points = shape.removal?.points
    if (!points || points.length < 3) return shape
    const xs = points.map((point) => point.x)
    const ys = points.map((point) => point.y)
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    return {
      ...shape,
      kind: 'freehand',
      x,
      y,
      width: Math.max(...xs) - x,
      height: Math.max(...ys) - y,
      points,
    }
  },
} as const

/** A box's ellipse as a closed ring of normalised points. */
export const ellipsePoints = (
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  segments = 24,
): Point[] => {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2
    return { x: cx + (box.width / 2) * Math.cos(angle), y: cy + (box.height / 2) * Math.sin(angle) }
  })
}
