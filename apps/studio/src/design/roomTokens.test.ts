// Rules: visual-language.md "The room" and "Accessibility"; DESIGN.md The Lit Room Rule and The
// Fixed State Rule. Contrast is measured on the sRGB the browser paints, in every room.
import { describe, expect, it } from 'vitest'
import { contrastRatio, oklchToSrgb } from './oklch'
import {
  NEUTRAL_ROOM,
  type Room,
  ROOM_CHROMA_MAX,
  ROOM_CHROMA_MIN,
  roomColour,
  type RoomTokenName,
  roomTokens,
  roomTokensCss,
  stateColours,
  type StateColourName,
} from './roomTokens'

const everyRoom: ReadonlyArray<Room> = [
  NEUTRAL_ROOM,
  ...Array.from({ length: 72 }, (_, step) => step * 5).flatMap((hue) =>
    [ROOM_CHROMA_MIN, 0.06, 0.09, ROOM_CHROMA_MAX].map((chroma) => ({ hue, chroma })),
  ),
]

const painted = (name: RoomTokenName, room: Room) => oklchToSrgb(roomColour(name, room))

const worstContrast = (foreground: RoomTokenName, background: RoomTokenName): number =>
  Math.min(
    ...everyRoom.map((room) => contrastRatio(painted(foreground, room), painted(background, room))),
  )

const worstStateContrast = (state: StateColourName, background: RoomTokenName): number =>
  Math.min(
    ...everyRoom.map((room) =>
      contrastRatio(oklchToSrgb(stateColours[state]), painted(background, room)),
    ),
  )

describe('room tokens', () => {
  it('keep each lightness fixed, whatever the room (The Lit Room Rule)', () => {
    for (const name of Object.keys(roomTokens) as RoomTokenName[]) {
      const lightnesses = new Set(everyRoom.map((room) => roomColour(name, room).lightness))
      expect(lightnesses.size).toBe(1)
    }
  })

  it('take their hue from the room', () => {
    expect(roomColour('room-ground', { hue: 140, chroma: 0.08 }).hue).toBe(140)
  })

  it('match DESIGN.md in the neutral room', () => {
    expect(roomColour('room-ground', NEUTRAL_ROOM).chroma).toBeCloseTo(0.0135, 4)
    expect(roomColour('work-light', NEUTRAL_ROOM).chroma).toBeCloseTo(0.053, 4)
    expect(roomColour('room-text-quiet', NEUTRAL_ROOM).chroma).toBeCloseTo(0.0181, 3)
  })

  it.each([
    ['room-text', 'room-ground'],
    ['room-text', 'room-chrome'],
    ['room-text', 'room-surface-raised'],
    ['room-text-quiet', 'room-ground'],
    ['room-text-quiet', 'room-chrome'],
    ['room-text-quiet', 'room-surface'],
    ['room-text-quiet', 'room-surface-raised'],
    ['work-light-ink', 'work-light'],
    ['work-light-ink', 'work-light-hover'],
    ['work-light', 'room-ground'],
    ['room-ground', 'room-text'],
  ] as const)('give %s on %s at least 4.5:1 in every room (WCAG 2.2 AA text)', (fore, back) => {
    expect(worstContrast(fore, back)).toBeGreaterThanOrEqual(4.5)
  })

  it('give the focus ring (work light) 3:1 against the chrome and surfaces in every room', () => {
    expect(worstContrast('work-light', 'room-chrome')).toBeGreaterThanOrEqual(3)
    expect(worstContrast('work-light', 'room-surface-raised')).toBeGreaterThanOrEqual(3)
  })

  it.each(Object.keys(stateColours) as StateColourName[])(
    'keep %s legible as text on the ground in every room (The Fixed State Rule)',
    (state) => {
      expect(worstStateContrast(state, 'room-ground')).toBeGreaterThanOrEqual(4.5)
    },
  )

  it('write every token as a custom property on the room hue and chroma', () => {
    const css = roomTokensCss()
    expect(css).toContain(
      '--room-ground: oklch(0.165 calc(var(--room-c) * 0.45 + 0) var(--room-h));',
    )
    expect(css).toContain('--room-text: oklch(0.97 0.008 var(--room-h));')
    expect(css).toContain('--state-failed: oklch(0.72 0.17 28);')
  })
})
