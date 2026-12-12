import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

// The Worker bundle imports precompiled `.wasm` modules; under Node the same codec files are
// compiled here, so the real jsquash encoder and decoder run.
const require = createRequire(import.meta.url)
// Node's WebAssembly compiles; the Worker types only describe precompiled modules.
const nodeWebAssembly = WebAssembly as unknown as {
  compile: (bytes: Uint8Array) => Promise<WebAssembly.Module>
}
const compiled = (specifier: string) =>
  nodeWebAssembly.compile(readFileSync(require.resolve(specifier)))

vi.mock('@jsquash/webp/codec/enc/webp_enc_simd.wasm', async () => ({
  default: await compiled('@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
}))
vi.mock('@jsquash/webp/codec/dec/webp_dec.wasm', async () => ({
  default: await compiled('@jsquash/webp/codec/dec/webp_dec.wasm'),
}))
vi.mock('@jsquash/png/codec/pkg/squoosh_png_bg.wasm', async () => ({
  default: await compiled('@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
}))
vi.mock('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm', async () => ({
  default: await compiled('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'),
}))

const { encodeWebpPicture } = await import('./imageEncode')
const { decodePicture } = await import('./imageDecode')

/** A 16 × 8 picture: left half red, right half blue, fully opaque. */
const halves = () => {
  const width = 16
  const height = 8
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      data.set(x < width / 2 ? [220, 30, 30, 255] : [30, 30, 220, 255], at)
    }
  }
  return { width, height, data }
}

const pixel = (picture: { width: number; data: ArrayLike<number> }, x: number, y: number) => {
  const at = (y * picture.width + x) * 4
  return [picture.data[at], picture.data[at + 1], picture.data[at + 2], picture.data[at + 3]]
}

describe('encodeWebpPicture', () => {
  it('encodes RGBA as a WebP the decoder reads back at the same size and colours', async () => {
    const source = halves()
    const bytes = await encodeWebpPicture(source)

    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe('WEBP')

    const decoded = await decodePicture(bytes)
    expect({ width: decoded.width, height: decoded.height }).toEqual({ width: 16, height: 8 })
    // Lossy at quality 85: colours land within a small tolerance away from the seam.
    for (const [x, expected] of [
      [1, [220, 30, 30, 255]],
      [14, [30, 30, 220, 255]],
    ] as const) {
      const actual = pixel(decoded, x, 4)
      actual.forEach((channel, index) =>
        expect(Math.abs((channel ?? 0) - expected[index]!)).toBeLessThanOrEqual(12),
      )
    }
  })

  it('is deterministic: the same pixels encode to the same bytes', async () => {
    const first = await encodeWebpPicture(halves())
    const second = await encodeWebpPicture(halves())
    expect(first).toEqual(second)
  })
})
