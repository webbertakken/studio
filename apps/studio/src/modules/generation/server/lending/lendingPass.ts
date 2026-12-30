/**
 * The pass that opens the road for a machine (worker-pool.md, Lending): the machine makes it of its
 * token, and the studio of the hash that it keeps of that token. It opens nothing else here, and
 * says nothing of the token.
 */
import { hexOf } from '../../../../shared/kernel'

/** What the pass is for, so that no other use of the same key ever makes the same words. */
const PASS_PURPOSE = 'studio-worker lending pass v1'

const bytes = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text)

/** The pass of the machine whose token has this hash, in hexadecimal. */
export async function lendingPassOf(authTokenHash: string): Promise<string> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', bytes(authTokenHash), algorithm, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, bytes(PASS_PURPOSE))
  return hexOf(new Uint8Array(signature))
}
