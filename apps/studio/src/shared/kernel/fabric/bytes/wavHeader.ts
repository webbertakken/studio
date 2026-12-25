/**
 * What a WAV says of itself before its first sample.
 *
 * Lengths and filters are worked out from these numbers, so a file of some hundred bytes that lies about them costs
 * gigabytes of memory or a loop without an end. Whoever takes a WAV asks `refusal` first. A studio worker holds a WAV
 * to the same (its docs/runtime/job-inputs.md, "The most a task may ask").
 */

export type WavHeader = {
  /** 1 for whole numbers, 3 for floating point, 0xfffe for one of the two, named further on. */
  readonly kind: number
  readonly channels: number
  /** Samples a second, of each channel. */
  readonly rate: number
  readonly bits: number
  /** Where the samples start, and how many bytes of them the file claims to hold. */
  readonly start: number
  readonly bytes: number
}

/** A telephone's rate to a studio recording's. */
const LEAST_RATE = 8_000
const MOST_RATE = 192_000
/** A 7.1 recording has eight. */
const MOST_CHANNELS = 8

const CHUNK_HEAD = 8
const FIRST_CHUNK = 12
const FORMAT_BYTES = 16

const nameAt = (view: DataView, at: number): string =>
  String.fromCharCode(...[0, 1, 2, 3].map((index) => view.getUint8(at + index)))

type Format = Pick<WavHeader, 'kind' | 'channels' | 'rate' | 'bits'>

const formatAt = (view: DataView, at: number): Format => ({
  kind: view.getUint16(at, true),
  channels: view.getUint16(at + 2, true),
  rate: view.getUint32(at + 4, true),
  bits: view.getUint16(at + 14, true),
})

export const WavHeader = {
  /** The header of `bytes`, or null when they are no WAV with a format and samples after it. */
  read: (bytes: Uint8Array): WavHeader | null => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (view.byteLength < FIRST_CHUNK || nameAt(view, 0) !== 'RIFF' || nameAt(view, 8) !== 'WAVE')
      return null
    let format: Format | null = null
    for (let at = FIRST_CHUNK; at + CHUNK_HEAD <= view.byteLength;) {
      const name = nameAt(view, at)
      const size = view.getUint32(at + 4, true)
      const start = at + CHUNK_HEAD
      if (name === 'fmt ' && size >= FORMAT_BYTES && start + FORMAT_BYTES <= view.byteLength)
        format = formatAt(view, start)
      if (name === 'data') return format === null ? null : { ...format, start, bytes: size }
      at = start + size + (size % 2)
    }
    return null
  },

  /** Why no recording says this of itself, in a file of `fileBytes`; null when one could. */
  refusal: ({ rate, channels, start, bytes }: WavHeader, fileBytes: number): string | null => {
    if (rate < LEAST_RATE || rate > MOST_RATE)
      return `it claims ${rate} samples a second; ${LEAST_RATE} to ${MOST_RATE} are read`
    if (channels < 1 || channels > MOST_CHANNELS)
      return `it claims ${channels} channels; 1 to ${MOST_CHANNELS} are read`
    return bytes > fileBytes - start
      ? `it claims ${bytes} bytes of sound and holds ${fileBytes - start}`
      : null
  },
} as const
