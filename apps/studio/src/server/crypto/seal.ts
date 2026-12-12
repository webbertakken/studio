// Secrets the studio must read back (an app's delivery signing secret) are sealed at rest:
// AES-GCM under a key derived (HKDF-SHA-256) from the studio's own secret, one purpose per key.
import { base64Of, bytesFromBase64 } from '../../shared/kernel'

const IV_BYTES = 12

const keyFor = async (rootSecret: string, purpose: string): Promise<CryptoKey> => {
  const root = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(rootSecret),
    'HKDF',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(0),
      info: new TextEncoder().encode(`studio:${purpose}`),
    },
    root,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Seal `plain` for `purpose`; the answer is `<iv>.<ciphertext>`, both base64. */
export const seal = async (rootSecret: string, purpose: string, plain: string): Promise<string> => {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await keyFor(rootSecret, purpose),
    new TextEncoder().encode(plain),
  )
  return `${base64Of(iv)}.${base64Of(new Uint8Array(sealed))}`
}

/** Open what `seal` made with the same secret and purpose; throws when it was tampered with. */
export const open = async (
  rootSecret: string,
  purpose: string,
  sealed: string,
): Promise<string> => {
  const [ivText, bodyText] = sealed.split('.')
  const iv = ivText ? bytesFromBase64(ivText) : null
  const body = bodyText ? bytesFromBase64(bodyText) : null
  if (iv?.length !== IV_BYTES || !body) throw new Error('not a sealed value')
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    await keyFor(rootSecret, purpose),
    body,
  )
  return new TextDecoder().decode(plain)
}
