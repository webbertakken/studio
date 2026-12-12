/**
 * SHA-256 over Web Crypto, as lower-case hex (docs/specs/003-system-architecture/monorepo.md): the
 * one digest behind every stored token hash, content address and pseudonymous uid, the same in the
 * Worker, the browser and Node.
 */

import { hexOf } from '../../fabric/bytes/hex'

const utf8 = new TextEncoder()

/** The SHA-256 of `input` as 64 lower-case hex digits; text is hashed as its UTF-8 bytes. */
export const sha256Hex = async (
  input: string | ArrayBuffer | Uint8Array<ArrayBuffer>,
): Promise<string> =>
  hexOf(
    await crypto.subtle.digest('SHA-256', typeof input === 'string' ? utf8.encode(input) : input),
  )
