// Rules: visual-language.md "The room": the most chromatic hue band decides; very dark, very light
// and grey pixels do not vote; chroma is clamped 0.035 to 0.12.
import { describe, expect, it } from 'vitest'
import { roomFromPixels } from './room'
import { NEUTRAL_ROOM, ROOM_CHROMA_MAX, ROOM_CHROMA_MIN } from './roomTokens'

type Rgb = readonly [number, number, number]

const picture = (...runs: ReadonlyArray<readonly [Rgb, number]>): number[] =>
  runs.flatMap(([[red, green, blue], count]) =>
    Array.from({ length: count }, () => [red, green, blue, 255]).flat(),
  )

describe('roomFromPixels', () => {
  it('lights a teal room for a teal picture', () => {
    const room = roomFromPixels(picture([[40, 140, 140], 100]))
    expect(room.hue).toBeGreaterThanOrEqual(180)
    expect(room.hue).toBeLessThanOrEqual(210)
  })

  it('lets the most chromatic band win over the most numerous', () => {
    const room = roomFromPixels(picture([[120, 130, 140], 300], [[230, 60, 40], 60]))
    expect(room.hue).toBeLessThan(45)
  })

  it('ignores very dark, very light and grey pixels', () => {
    const room = roomFromPixels(
      picture([[5, 5, 5], 500], [[252, 252, 252], 500], [[128, 128, 128], 500], [[60, 90, 200], 4]),
    )
    expect(room.hue).toBeGreaterThan(250)
    expect(room.hue).toBeLessThan(280)
  })

  it('stands in the neutral room when no pixel votes', () => {
    expect(roomFromPixels(picture([[128, 128, 128], 10]))).toEqual(NEUTRAL_ROOM)
    expect(roomFromPixels([])).toEqual(NEUTRAL_ROOM)
  })

  it('clamps a vivid picture to the chroma ceiling', () => {
    expect(roomFromPixels(picture([[255, 0, 0], 10])).chroma).toBe(ROOM_CHROMA_MAX)
  })

  it('lifts a barely tinted picture to the chroma floor', () => {
    expect(roomFromPixels(picture([[146, 128, 116], 10])).chroma).toBe(ROOM_CHROMA_MIN)
  })
})
