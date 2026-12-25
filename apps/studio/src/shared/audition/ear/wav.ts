import type { Sound } from './sound'

/** Reads and writes PCM WAV files of 16 bits: what the sound model answers, and what a browser plays anywhere. */

const PCM = 1
const EXTENSIBLE = 0xfffe
const BYTES = 2
const FULL = 32768
const HEADER = 44

type Format = { readonly channels: number; readonly rate: number }

const nameAt = (view: DataView, at: number): string =>
  String.fromCharCode(...[0, 1, 2, 3].map((index) => view.getUint8(at + index)))

const formatAt = (view: DataView, at: number): Format | null => {
  const kind = view.getUint16(at, true)
  const bits = view.getUint16(at + 14, true)
  if ((kind !== PCM && kind !== EXTENSIBLE) || bits !== BYTES * 8) return null
  return { channels: view.getUint16(at + 2, true), rate: view.getUint32(at + 4, true) }
}

const mixedAt = (view: DataView, at: number, bytes: number, { channels, rate }: Format): Sound => {
  const frames = Math.floor(bytes / (BYTES * channels))
  const samples = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0
    for (let channel = 0; channel < channels; channel++) {
      sum += view.getInt16(at + (frame * channels + channel) * BYTES, true)
    }
    samples[frame] = sum / channels / FULL
  }
  return { rate, samples }
}

/** The file's sound with its channels mixed into one, or null when it is no 16-bit PCM WAV. */
const read = (bytes: Uint8Array): Sound | null => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.byteLength < HEADER || nameAt(view, 0) !== 'RIFF' || nameAt(view, 8) !== 'WAVE')
    return null
  let format: Format | null = null
  for (let at = 12; at + 8 <= view.byteLength;) {
    const name = nameAt(view, at)
    const size = view.getUint32(at + 4, true)
    if (name === 'fmt ') format = formatAt(view, at + 8)
    if (name === 'data' && format !== null) {
      return mixedAt(view, at + 8, Math.min(size, view.byteLength - at - 8), format)
    }
    at += 8 + size + (size % 2)
  }
  return null
}

const write = (sound: Sound): Uint8Array<ArrayBuffer> => {
  const size = sound.samples.length * BYTES
  const bytes = new Uint8Array(HEADER + size)
  const view = new DataView(bytes.buffer)
  const name = (at: number, text: string) =>
    Array.from({ length: text.length }, (_, index) =>
      view.setUint8(at + index, text.charCodeAt(index)),
    )
  name(0, 'RIFF')
  view.setUint32(4, HEADER - 8 + size, true)
  name(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, PCM, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sound.rate, true)
  view.setUint32(28, sound.rate * BYTES, true)
  view.setUint16(32, BYTES, true)
  view.setUint16(34, BYTES * 8, true)
  name(36, 'data')
  view.setUint32(40, size, true)
  sound.samples.forEach((sample, index) => {
    const clipped = Math.max(-1, Math.min(1, sample))
    view.setInt16(HEADER + index * BYTES, Math.round(clipped * (FULL - 1)), true)
  })
  return bytes
}

export const Wav = { read, write } as const
