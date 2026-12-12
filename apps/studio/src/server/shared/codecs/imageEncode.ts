/**
 * Encode RGBA pixels as WebP in the Worker with the jsquash WASM codec (SIMD build, which every
 * Workers runtime supports), initialised once per isolate on first use. `imageEncode.test.ts` runs
 * the real codec under Node by compiling the same `.wasm` files; other tests fake the encoder port.
 */

import WEBP_ENC_WASM from '@jsquash/webp/codec/enc/webp_enc_simd.wasm'
import encodeWebp, { init as initWebpEncoder } from '@jsquash/webp/encode'
import type { DecodedPicture } from './decodedPicture'

/** The served-photo WebP quality: the same as the studio variants. */
const SERVED_WEBP_QUALITY = 85

let ready: Promise<unknown> | null = null

/** Encode RGBA as WebP; served photos use the default quality, a submission its own. */
export const encodeWebpPicture = async (
  picture: DecodedPicture,
  quality: number = SERVED_WEBP_QUALITY,
): Promise<Uint8Array> => {
  ready ??= initWebpEncoder(WEBP_ENC_WASM)
  await ready
  const data = new Uint8ClampedArray(picture.data)
  const encoded = await encodeWebp(
    { data, width: picture.width, height: picture.height, colorSpace: 'srgb' },
    { quality },
  )
  return new Uint8Array(encoded)
}
