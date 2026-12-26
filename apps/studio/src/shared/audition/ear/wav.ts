import { WavHeader } from '../../kernel'
import type { Sound } from './sound'

/** Reads and writes PCM WAV files of 16 bits: what the sound model answers, and what a browser plays anywhere. */

const PCM = 1
const EXTENSIBLE = 0xfffe
const BYTES = 2
const FULL = 32768
const HEADER = 44

const mixed = (view: DataView, { start, bytes, channels, rate }: WavHeader): Sound => {
  const frames = Math.floor(bytes / (BYTES * channels))
  const samples = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0
    for (let channel = 0; channel < channels; channel++) {
      sum += view.getInt16(start + (frame * channels + channel) * BYTES, true)
    }
    samples[frame] = sum / channels / FULL
  }
  return { rate, samples }
}

const isRead = ({ kind, bits }: WavHeader): boolean =>
  (kind === PCM || kind === EXTENSIBLE) && bits === BYTES * 8

/**
 * The file's sound with its channels mixed into one, or null when it is no 16-bit PCM WAV, or says of itself what no
 * recording has. A file cut short is read as far as it goes.
 */
const read = (bytes: Uint8Array): Sound | null => {
  const said = WavHeader.read(bytes)
  if (said === null || !isRead(said)) return null
  const held = { ...said, bytes: Math.min(said.bytes, bytes.length - said.start) }
  return WavHeader.refusal(held, bytes.length) === null
    ? mixed(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), held)
    : null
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
