import { clamp, unreachable } from '../../../../shared/kernel'

/**
 * The 3D viewer's rules, apart from WebGL (information-architecture.md, Make: 3D): how a model
 * is framed, how the keys move the camera, and the lighting choices.
 */

/** A point or a direction in the scene. */
export type Vector = { readonly x: number; readonly y: number; readonly z: number }

/** Where the camera looks from and at. */
export type View = { readonly position: Vector; readonly target: Vector }

/** The camera's vertical field of view, in degrees. */
export const FIELD_OF_VIEW_DEG = 35
/** How far beyond the model's bounding sphere the camera stands, so the model never touches the edge. */
const FRAME_MARGIN = 1.35
/** The direction a model is first seen from: in front, a little above and to the right. */
const FIRST_LOOK: Vector = { x: 0.55, y: 0.35, z: 1 }
/** One arrow key's turn, in radians (15°). */
export const KEY_TURN_RAD = Math.PI / 12
/** One `+` or `-`: the distance shrinks or grows by this factor. */
export const KEY_ZOOM = 1.2
/** The camera never comes nearer than this share of the framed distance, nor further than this many times it. */
export const ZOOM_LIMITS = { near: 0.25, far: 4 } as const
/** The camera stays this far from straight above or below (radians), so it never flips. */
const POLE_GAP_RAD = 0.05

const length = (v: Vector) => Math.hypot(v.x, v.y, v.z)
const scaled = (v: Vector, by: number): Vector => ({ x: v.x * by, y: v.y * by, z: v.z * by })
const plus = (a: Vector, b: Vector): Vector => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const minus = (a: Vector, b: Vector): Vector => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })

/** The view that shows a model whose bounding sphere has this centre and radius, whole. */
export const framedView = (center: Vector, radius: number): View => {
  const safeRadius = radius > 0 ? radius : 1
  const distance = (safeRadius * FRAME_MARGIN) / Math.sin(((FIELD_OF_VIEW_DEG / 2) * Math.PI) / 180)
  const direction = scaled(FIRST_LOOK, 1 / length(FIRST_LOOK))
  return { position: plus(center, scaled(direction, distance)), target: center }
}

/** A model’s picture stands this much nearer than its frame: whole, but filling a tile. */
const PICTURE_NEARER = 0.8

/** The view a model’s picture is drawn from: the one it is first seen from, nearer. */
export const pictureView = (framed: View): View => ({
  target: framed.target,
  position: plus(framed.target, scaled(minus(framed.position, framed.target), PICTURE_NEARER)),
})

/** Turn the camera around the target: `azimuth` around the vertical, `polar` towards a pole. */
export const orbited = (view: View, azimuth: number, polar: number): View => {
  const offset = minus(view.position, view.target)
  const radius = length(offset)
  const theta = Math.atan2(offset.x, offset.z) + azimuth
  const phi = clamp(Math.acos(offset.y / radius) + polar, POLE_GAP_RAD, Math.PI - POLE_GAP_RAD)
  return {
    target: view.target,
    position: plus(view.target, {
      x: radius * Math.sin(phi) * Math.sin(theta),
      y: radius * Math.cos(phi),
      z: radius * Math.sin(phi) * Math.cos(theta),
    }),
  }
}

/** Move the camera towards (`factor` < 1) or away from the target, within the zoom limits of `framed`. */
const zoomed = (view: View, factor: number, framed: View): View => {
  const offset = minus(view.position, view.target)
  const framedDistance = length(minus(framed.position, framed.target))
  const distance = clamp(
    length(offset) * factor,
    framedDistance * ZOOM_LIMITS.near,
    framedDistance * ZOOM_LIMITS.far,
  )
  return {
    target: view.target,
    position: plus(view.target, scaled(offset, distance / length(offset))),
  }
}

export type KeyAction = 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset'

/** What a key does in the focused viewer; null for a key it leaves alone. */
export const keyAction = (key: string): KeyAction | null => {
  switch (key) {
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
    case '+':
    case '=':
      return 'in'
    case '-':
    case '_':
      return 'out'
    case '0':
      return 'reset'
    default:
      return null
  }
}

/** The view after a key's action, from `view`, with `framed` the view a reset returns to. */
export const viewAfter = (action: KeyAction, view: View, framed: View): View => {
  switch (action) {
    case 'left':
      return orbited(view, -KEY_TURN_RAD, 0)
    case 'right':
      return orbited(view, KEY_TURN_RAD, 0)
    case 'up':
      return orbited(view, 0, -KEY_TURN_RAD)
    case 'down':
      return orbited(view, 0, KEY_TURN_RAD)
    case 'in':
      return zoomed(view, 1 / KEY_ZOOM, framed)
    case 'out':
      return zoomed(view, KEY_ZOOM, framed)
    case 'reset':
      return framed
    default:
      return unreachable(action)
  }
}

/** One light in a lighting choice: its kind, intensity and, for a directional light, where it shines from. */
type Light =
  | { readonly kind: 'ambient'; readonly intensity: number }
  | {
      readonly kind: 'hemisphere'
      readonly intensity: number
      readonly sky: number
      readonly ground: number
    }
  | { readonly kind: 'directional'; readonly intensity: number; readonly from: Vector }

export type Lighting = {
  readonly id: 'studio' | 'soft' | 'rim'
  readonly label: string
  /** Reflections from a soft room (three's procedural RoomEnvironment, nothing downloaded). */
  readonly room: boolean
  readonly lights: ReadonlyArray<Light>
}

/** The lighting choices, the first the default. */
export const LIGHTINGS: readonly [Lighting, ...Lighting[]] = [
  {
    id: 'studio',
    label: 'Studio',
    room: true,
    lights: [
      { kind: 'directional', intensity: 1.6, from: { x: 3, y: 4, z: 5 } },
      { kind: 'directional', intensity: 0.5, from: { x: -4, y: 2, z: 2 } },
    ],
  },
  {
    id: 'soft',
    label: 'Soft',
    room: true,
    lights: [{ kind: 'hemisphere', intensity: 1.2, sky: 0xf4f1ea, ground: 0x3a3f4b }],
  },
  {
    id: 'rim',
    label: 'Rim',
    room: false,
    lights: [
      { kind: 'ambient', intensity: 0.25 },
      { kind: 'directional', intensity: 2.4, from: { x: -3, y: 3, z: -4 } },
      { kind: 'directional', intensity: 2.4, from: { x: 3, y: 2, z: -4 } },
      { kind: 'directional', intensity: 0.6, from: { x: 0, y: 2, z: 5 } },
    ],
  },
]
