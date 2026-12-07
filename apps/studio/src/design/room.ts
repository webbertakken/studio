// The room takes its colour from the work (visual-language.md, "The room"): the picture's most
// chromatic hue band gives the hue, that band's mean chroma (clamped) the chroma. Very dark, very
// light and grey pixels do not vote.

import { srgbToOklch } from './oklch'
import { NEUTRAL_ROOM, type Room, ROOM_CHROMA_MAX, ROOM_CHROMA_MIN } from './roomTokens'

/** The picture is drawn this small before it is read (.impeccable/design.json, sampling). */
export const ROOM_SAMPLE_SIZE = 48

const HUE_BINS = 24
const BIN_WIDTH = 360 / HUE_BINS
const VOTING_LIGHTNESS_MIN = 0.18
const VOTING_LIGHTNESS_MAX = 0.94
const VOTING_CHROMA_MIN = 0.025

type Bin = { weight: number; count: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** The room for a picture's RGBA pixels; a picture with no voting pixel stands in the neutral room. */
export const roomFromPixels = (pixels: ArrayLike<number>): Room => {
  const bins: Bin[] = Array.from({ length: HUE_BINS }, () => ({ weight: 0, count: 0 }))
  for (let index = 0; index + 2 < pixels.length; index += 4) {
    const colour = srgbToOklch({
      red: pixels[index] ?? 0,
      green: pixels[index + 1] ?? 0,
      blue: pixels[index + 2] ?? 0,
    })
    const votes =
      colour.lightness >= VOTING_LIGHTNESS_MIN &&
      colour.lightness <= VOTING_LIGHTNESS_MAX &&
      colour.chroma >= VOTING_CHROMA_MIN
    if (!votes) continue
    const bin = bins[Math.floor(colour.hue / BIN_WIDTH) % HUE_BINS]
    if (!bin) continue
    bin.weight += colour.chroma
    bin.count += 1
  }
  let best: { index: number; bin: Bin } | undefined
  for (const [index, bin] of bins.entries()) {
    if (bin.count > 0 && (!best || bin.weight > best.bin.weight)) best = { index, bin }
  }
  if (!best) return NEUTRAL_ROOM
  return {
    hue: Math.round(best.index * BIN_WIDTH + BIN_WIDTH / 2),
    chroma: clamp(best.bin.weight / best.bin.count, ROOM_CHROMA_MIN, ROOM_CHROMA_MAX),
  }
}
