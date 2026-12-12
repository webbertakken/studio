/**
 * Pictures by their bytes: the format a file's magic bytes name, and the size its header states.
 *
 * The one reader behind every upload check (photo submissions, studio pictures, bug-report
 * screenshots, share previews), so a file name or a declared type is never trusted, and a
 * decompression bomb is refused from its header before any decode.
 */

import { isOneOf } from '../patterns/isOneOf'

export const PICTURE_FORMATS = ['jpeg', 'png', 'webp'] as const

/** A picture format the platform reads: JPEG, PNG or WebP. */
export type PictureFormat = (typeof PICTURE_FORMATS)[number]

/** The file extension a stored picture is written with. */
export type PictureFileExtension = 'jpg' | 'png' | 'webp'

/** The media type a picture is served as. */
export type PictureContentType = `image/${PictureFormat}`

/** A picture's width and height in pixels, both above zero. */
export type PictureSize = { readonly width: number; readonly height: number }

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]
const RIFF = [0x52, 0x49, 0x46, 0x46]
const WEBP = [0x57, 0x45, 0x42, 0x50]

const FILE_EXTENSIONS: Readonly<Record<PictureFormat, PictureFileExtension>> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
}

const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>, offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((byte, index) => bytes[offset + index] === byte)

const chunkName = (bytes: Uint8Array, offset: number): string =>
  String.fromCodePoint(...bytes.subarray(offset, offset + 4))

/** Reads little- and big-endian integers, or null past the end of the bytes. */
const reader = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const fits = (offset: number, count: number): boolean =>
    offset >= 0 && offset + count <= bytes.length
  return {
    byte: (offset: number): number | null => bytes[offset] ?? null,
    u16be: (offset: number): number | null => (fits(offset, 2) ? view.getUint16(offset) : null),
    u16le: (offset: number): number | null =>
      fits(offset, 2) ? view.getUint16(offset, true) : null,
    u24le: (offset: number): number | null =>
      fits(offset, 3) ? view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16) : null,
    u32be: (offset: number): number | null => (fits(offset, 4) ? view.getUint32(offset) : null),
    u32le: (offset: number): number | null =>
      fits(offset, 4) ? view.getUint32(offset, true) : null,
  }
}

const sized = (width: number | null, height: number | null): PictureSize | null =>
  width && height ? { width, height } : null

const pngSize = (bytes: Uint8Array): PictureSize | null => {
  if (chunkName(bytes, 12) !== 'IHDR') return null
  const read = reader(bytes)
  return sized(read.u32be(16), read.u32be(20))
}

/** JPEG frame markers (SOF0–SOF15) other than DHT (C4), JPG (C8) and DAC (CC). */
const isFrameMarker = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** Markers that stand alone, with no length: RST0–RST7 and TEM. */
const isStandaloneMarker = (marker: number): boolean =>
  (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01

const START_OF_SCAN = 0xda

const jpegSize = (bytes: Uint8Array): PictureSize | null => {
  const read = reader(bytes)
  let offset = 2
  while (offset < bytes.length) {
    if (read.byte(offset) !== 0xff) return null
    // Any number of 0xFF fill bytes may precede a marker.
    while (read.byte(offset + 1) === 0xff) offset += 1
    const marker = read.byte(offset + 1)
    if (marker === null || marker === START_OF_SCAN) return null
    if (isStandaloneMarker(marker)) {
      offset += 2
      continue
    }
    if (isFrameMarker(marker)) return sized(read.u16be(offset + 7), read.u16be(offset + 5))
    const length = read.u16be(offset + 2)
    if (length === null || length < 2) return null
    offset += 2 + length
  }
  return null
}

const VP8_START_CODE = [0x9d, 0x01, 0x2a]
const VP8L_SIGNATURE = 0x2f
const FOURTEEN_BITS = 0x3fff

const webpSize = (bytes: Uint8Array): PictureSize | null => {
  const read = reader(bytes)
  switch (chunkName(bytes, 12)) {
    case 'VP8 ': {
      if (!startsWith(bytes, VP8_START_CODE, 23)) return null
      const width = read.u16le(26)
      const height = read.u16le(28)
      return sized(width && width & FOURTEEN_BITS, height && height & FOURTEEN_BITS)
    }
    case 'VP8L': {
      if (read.byte(20) !== VP8L_SIGNATURE) return null
      const bits = read.u32le(21)
      if (bits === null) return null
      return sized((bits & FOURTEEN_BITS) + 1, ((bits >>> 14) & FOURTEEN_BITS) + 1)
    }
    case 'VP8X': {
      const width = read.u24le(24)
      const height = read.u24le(27)
      return sized(width === null ? null : width + 1, height === null ? null : height + 1)
    }
    default: {
      return null
    }
  }
}

export const PictureFormat = {
  /** The format the magic bytes name; null for anything else. */
  sniff: (bytes: Uint8Array): PictureFormat | null => {
    if (startsWith(bytes, PNG_SIGNATURE)) return 'png'
    if (startsWith(bytes, JPEG_SIGNATURE)) return 'jpeg'
    if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return 'webp'
    return null
  },

  /** The format a file extension names, in either case (`jpg` and `jpeg` alike); null otherwise. */
  fromExtension: (extension: string): PictureFormat | null => {
    const lowerCase = extension.toLowerCase()
    const format = lowerCase === 'jpg' ? 'jpeg' : lowerCase
    return isOneOf(PICTURE_FORMATS, format) ? format : null
  },

  contentTypeOf: (format: PictureFormat): PictureContentType => `image/${format}`,

  extensionOf: (format: PictureFormat): PictureFileExtension => FILE_EXTENSIONS[format],
} as const

export const PictureSize = {
  /** The size the picture's header states, read without decoding it; null when unreadable. */
  ofHeader: (bytes: Uint8Array): PictureSize | null => {
    switch (PictureFormat.sniff(bytes)) {
      case 'png': {
        return pngSize(bytes)
      }
      case 'jpeg': {
        return jpegSize(bytes)
      }
      case 'webp': {
        return webpSize(bytes)
      }
      case null:
      default: {
        return null
      }
    }
  },
} as const
