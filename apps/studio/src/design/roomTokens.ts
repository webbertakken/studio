// The lit room's colours (DESIGN.md, The Lit Room Rule): each room token is
// oklch(<fixed lightness> <room chroma × factor + offset> <room hue>). The work in focus sets the
// room's hue and chroma (room.ts); lightness never moves, so contrast holds in every room.
// Factors are .impeccable/design.json's roomDerivation with its tone (room chroma × 0.45) folded in.

import type { Oklch } from './oklch'

export type Room = { readonly hue: number; readonly chroma: number }

/** Where no work is in focus (The Quiet Room Rule). */
export const NEUTRAL_ROOM: Room = { hue: 250, chroma: 0.03 }

/** A grey picture lights a quiet room; a vivid one never floods it (visual-language.md). */
export const ROOM_CHROMA_MIN = 0.035
export const ROOM_CHROMA_MAX = 0.12

type RoomToken = {
  readonly lightness: number
  readonly chromaFactor: number
  readonly chromaOffset: number
}

const TONE = 0.45

export const roomTokens = {
  'room-ground': { lightness: 0.165, chromaFactor: TONE, chromaOffset: 0 },
  'room-chrome': { lightness: 0.145, chromaFactor: TONE, chromaOffset: 0 },
  'room-surface': { lightness: 0.205, chromaFactor: TONE * 1.1, chromaOffset: 0 },
  'room-surface-raised': { lightness: 0.25, chromaFactor: TONE * 1.15, chromaOffset: 0 },
  'room-hairline': { lightness: 0.29, chromaFactor: TONE * 0.9, chromaOffset: 0 },
  'room-hairline-strong': { lightness: 0.38, chromaFactor: TONE * 0.9, chromaOffset: 0 },
  'room-text': { lightness: 0.97, chromaFactor: 0, chromaOffset: 0.008 },
  'room-text-quiet': { lightness: 0.78, chromaFactor: TONE * 0.6, chromaOffset: 0.01 },
  'work-light': { lightness: 0.87, chromaFactor: 1.1, chromaOffset: 0.02 },
  'work-light-hover': { lightness: 0.92, chromaFactor: 1.1, chromaOffset: 0.02 },
  'work-light-ink': { lightness: 0.2, chromaFactor: TONE * 1.2, chromaOffset: 0 },
} as const satisfies Record<string, RoomToken>

export type RoomTokenName = keyof typeof roomTokens

/** Run and review states never follow the room (The Fixed State Rule). */
export const stateColours = {
  'state-running': { lightness: 0.82, chroma: 0.1, hue: 230 },
  'state-done': { lightness: 0.8, chroma: 0.14, hue: 155 },
  'state-waiting': { lightness: 0.84, chroma: 0.13, hue: 80 },
  'state-failed': { lightness: 0.72, chroma: 0.17, hue: 28 },
  'state-failed-text': { lightness: 0.78, chroma: 0.14, hue: 28 },
} as const satisfies Record<string, Oklch>

export type StateColourName = keyof typeof stateColours

/** A room token's colour in a given room. */
export const roomColour = (name: RoomTokenName, room: Room): Oklch => {
  const token: RoomToken = roomTokens[name]
  return {
    lightness: token.lightness,
    chroma: room.chroma * token.chromaFactor + token.chromaOffset,
    hue: room.hue,
  }
}

const round = (value: number): string => String(Math.round(value * 10_000) / 10_000)

const roomTokenCss = (token: RoomToken): string => {
  const chroma =
    token.chromaFactor === 0
      ? round(token.chromaOffset)
      : `calc(var(--room-c) * ${round(token.chromaFactor)} + ${round(token.chromaOffset)})`
  return `oklch(${round(token.lightness)} ${chroma} var(--room-h))`
}

const stateCss = ({ lightness, chroma, hue }: Oklch): string =>
  `oklch(${round(lightness)} ${round(chroma)} ${round(hue)})`

/** The custom properties the stylesheet reads, derived from the tables above. */
export const roomTokensCss = (): string => {
  const room = Object.entries(roomTokens).map(
    ([name, token]) => `  --${name}: ${roomTokenCss(token)};`,
  )
  const states = Object.entries(stateColours).map(
    ([name, colour]) => `  --${name}: ${stateCss(colour)};`,
  )
  return [':root {', ...room, ...states, '}', ''].join('\n')
}
