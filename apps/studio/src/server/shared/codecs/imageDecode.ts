/**
 * Decode stored pictures to RGBA in the Worker with the jsquash WASM codecs (WebP, PNG, JPEG). Each
 * codec is initialised once per isolate from its precompiled module, on first use. Worker-only:
 * `.wasm` imports need the wrangler bundle, so unit tests fake the decoder port instead.
 */

import JPEG_WASM from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'
import decodeJpeg, { init as initJpeg } from '@jsquash/jpeg/decode'
import PNG_WASM from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm'
import decodePng, { init as initPng } from '@jsquash/png/decode'
import WEBP_WASM from '@jsquash/webp/codec/dec/webp_dec.wasm'
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode'
import { PictureFormat } from '../../../shared/kernel'
import type { DecodedPicture } from './decodedPicture'

let ready: Promise<unknown> | null = null

const initCodecs = (): Promise<unknown> => {
  ready ??= Promise.all([initWebp(WEBP_WASM), initPng(PNG_WASM), initJpeg(JPEG_WASM)])
  return ready
}

/** Decode PNG, JPEG or WebP bytes to 8-bit RGBA; throws for anything else. */
export const decodePicture = async (bytes: Uint8Array): Promise<DecodedPicture> => {
  const format = PictureFormat.sniff(bytes)
  if (!format) throw new Error('unsupported picture format')
  await initCodecs()
  const buffer = bytes.slice().buffer
  const image =
    format === 'png'
      ? await decodePng(buffer)
      : format === 'jpeg'
        ? await decodeJpeg(buffer)
        : await decodeWebp(buffer)
  return { width: image.width, height: image.height, data: image.data }
}
