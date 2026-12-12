/**
 * Base64: bytes as text, in the standard alphabet (RFC 4648 §4) or the URL-safe one (§5)
 * (docs/specs/003-system-architecture/monorepo.md).
 *
 * The one codec behind every token, signature, ticket, data URL and packed record written as
 * base64, so a value encoded on one runtime reads the same on every other. Decoders refuse
 * anything outside their alphabet instead of throwing, so a caller at a trust boundary handles
 * malformed input as one null.
 */

import { cryptoEntropy } from './entropy'

const STANDARD = /^[\d+/A-Za-z]*={0,2}$/
const URL_SAFE = /^[\w-]*={0,2}$/

/** Bytes per `String.fromCharCode` call: well under every engine's argument limit. */
const CHUNK_BYTES = 0x80_00

const bytesOf = (source: ArrayBuffer | ArrayBufferView): Uint8Array =>
  ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source)

const binaryOf = (bytes: Uint8Array): string => {
  let binary = ''
  for (let start = 0; start < bytes.length; start += CHUNK_BYTES)
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK_BYTES))
  return binary
}

const bytesOfBinary = (binary: string): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Decodes standard base64 that already passed its alphabet check; null when its length is not. */
const decode = (base64: string): Uint8Array<ArrayBuffer> | null => {
  try {
    return bytesOfBinary(atob(base64))
  } catch {
    return null
  }
}

/** The bytes as standard, padded base64; a view writes only the bytes it spans. */
export const base64Of = (source: ArrayBuffer | ArrayBufferView): string =>
  btoa(binaryOf(bytesOf(source)))

/** The bytes standard base64 writes, padded or not; null when it is not standard base64. */
export const bytesFromBase64 = (base64: string): Uint8Array<ArrayBuffer> | null =>
  STANDARD.test(base64) ? decode(base64) : null

/** The bytes as URL-safe, unpadded base64 (JWT segments, tokens and tickets in URLs). */
export const base64UrlOf = (source: ArrayBuffer | ArrayBufferView): string =>
  base64Of(source).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

/** The bytes URL-safe base64 writes, padded or not; null when it is not URL-safe base64. */
export const bytesFromBase64Url = (base64Url: string): Uint8Array<ArrayBuffer> | null =>
  URL_SAFE.test(base64Url) ? decode(base64Url.replaceAll('-', '+').replaceAll('_', '/')) : null

/**
 * `byteCount` bytes from the platform's CSPRNG, as URL-safe unpadded base64: a capability token,
 * a secret or a PKCE verifier no one can guess.
 */
export const randomBase64Url = (byteCount: number): string => base64UrlOf(cryptoEntropy(byteCount))
