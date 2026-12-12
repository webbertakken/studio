/**
 * Minimal picture headers for upload tests: just enough bytes for the magic-byte sniff
 * (`PictureFormat.sniff`) and the header size reader (`PictureSize.ofHeader`). They are not
 * decodable pictures; tests that decode use real encoders.
 */

const u16be = (value: number): number[] => [(value >> 8) & 0xff, value & 0xff]
const u16le = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff]
const u24le = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]
const u32be = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
]
const u32le = (value: number): number[] => u32be(value).toReversed()
const ascii = (text: string): number[] => Array.from(new TextEncoder().encode(text))

/** A PNG signature plus its IHDR chunk. */
export const pngHeader = (width: number, height: number): Uint8Array =>
  new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...u32be(13),
    ...ascii('IHDR'),
    ...u32be(width),
    ...u32be(height),
    8,
    6,
    0,
    0,
    0,
  ])

/**
 * A JPEG start, an APP1 (EXIF-like) segment, a Huffman table segment (`C4`, never a frame) and the
 * frame header: `C0` baseline or `C2` progressive.
 */
export const jpegHeader = (
  width: number,
  height: number,
  frameMarker: 0xc0 | 0xc2 = 0xc0,
): Uint8Array =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    ...u16be(8),
    ...ascii('Exif'),
    0,
    0,
    0xff,
    0xc4,
    ...u16be(4),
    0,
    0,
    // A fill byte before the frame marker is legal.
    0xff,
    0xff,
    frameMarker,
    ...u16be(17),
    8,
    ...u16be(height),
    ...u16be(width),
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ])

const riff = (chunk: string, payload: number[]): Uint8Array =>
  new Uint8Array([
    ...ascii('RIFF'),
    ...u32le(0),
    ...ascii('WEBP'),
    ...ascii(chunk),
    ...u32le(payload.length),
    ...payload,
  ])

/** A lossy WebP (`VP8 `) key frame header. */
export const webpVp8Header = (width: number, height: number): Uint8Array =>
  riff('VP8 ', [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, ...u16le(width), ...u16le(height)])

/** A lossless WebP (`VP8L`) header. */
export const webpVp8lHeader = (width: number, height: number): Uint8Array => {
  const bits = (width - 1) | ((height - 1) << 14)
  return riff('VP8L', [0x2f, bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, bits >>> 24])
}

/** An extended WebP (`VP8X`) header. */
export const webpVp8xHeader = (width: number, height: number): Uint8Array =>
  riff('VP8X', [0x10, 0, 0, 0, ...u24le(width - 1), ...u24le(height - 1)])
