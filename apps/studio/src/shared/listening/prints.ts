import { bytesFromBase64 } from '../kernel'

/** How alike two takes sound, by the prints a judge sends of them (docs/specs/009-generation/audio-judges.md). */

/** A print's 512 numbers, at a length of 1; a print of silence has no direction and is all noughts. */
const read = (print: string): Float32Array => {
  const bytes = bytesFromBase64(print) ?? new Uint8Array(0)
  const numbers = Float32Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length))
  const length = Math.hypot(...numbers)
  return length === 0 ? numbers : numbers.map((one) => one / length)
}

/** From 0, nothing alike, to 1, the same. */
const likeness = (one: Float32Array, other: Float32Array): number => {
  let sum = 0
  for (const [index, value] of one.entries()) sum += value * (other[index] ?? 0)
  return Math.min(1, Math.max(0, sum))
}

export const Prints = { read, likeness } as const
