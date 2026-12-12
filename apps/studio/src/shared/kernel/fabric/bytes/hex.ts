import { cryptoEntropy } from './entropy'
/**
 * Hex: bytes as lower-case base-16 text, two digits a byte (docs/specs/003-system-architecture/monorepo.md).
 *
 * The one codec behind every digest, signature, token and id written as hex, so a value hashed or
 * signed on one runtime reads the same on every other.
 */

const HEX_DIGITS = /^(?:[\da-f]{2})*$/i

const bytesOf = (source: ArrayBuffer | ArrayBufferView): Uint8Array =>
  ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source)

/** The bytes as lower-case hex; a view writes only the bytes it spans. */
export const hexOf = (source: ArrayBuffer | ArrayBufferView): string =>
  Array.from(bytesOf(source), (byte) => byte.toString(16).padStart(2, '0')).join('')

/** The bytes `hex` writes, in either case; null when it is not whole pairs of hex digits. */
export const bytesFromHex = (hex: string): Uint8Array<ArrayBuffer> | null => {
  if (!HEX_DIGITS.test(hex)) return null
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  )
}

/** `byteCount` bytes from the platform's CSPRNG, as hex: a token, an id or a suffix no one can guess. */
export const randomHex = (byteCount: number): string => hexOf(cryptoEntropy(byteCount))
