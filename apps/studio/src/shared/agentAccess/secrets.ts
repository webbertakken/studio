/**
 * Secrets for agent access: opaque random tokens, stored only as their `sha256Hex`, and the uid hash
 * that names an account in labels without its raw uid. Web Crypto only, so the Worker, the browser
 * and Node share it.
 */

import { type PlayerUid, randomBase64Url } from '../kernel'
import { sha256Hex } from '../kernel'

const SECRET_BYTES = 32
const UID_HASH_LENGTH = 8

/** A fresh 256-bit secret, base64url, behind `prefix`. */
export const newSecret = (prefix: string): string => `${prefix}${randomBase64Url(SECRET_BYTES)}`

/** The account's uid hash: the first 8 hex characters of SHA-256(uid). */
export const uidHash = async (uid: PlayerUid): Promise<string> =>
  (await sha256Hex(uid)).slice(0, UID_HASH_LENGTH)
