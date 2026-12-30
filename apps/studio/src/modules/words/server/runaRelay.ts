import type { StudioEnv } from '../../../server/env'
import { API_V1 } from '../../../shared/apiPaths'
import { messageOf, Result } from '../../../shared/kernel'
import { parseStored } from '../../../shared/storedJson'
import type { WordsTask } from './wordsTasks'

/**
 * Tells Runa of words to be written (docs/specs/008-brainstorm/brainstorming.md, Words). Her relay keeps each message
 * until her computer has it. A message is signed as Standard Webhooks has it, and carries the one key that lets her
 * answer this task and no other; the key is made from the task's id, so it is stored nowhere.
 */
export type RunaRelay = {
  readonly tell: (task: WordsTask) => Promise<Result<true, { readonly message: string }>>
  readonly keyHolds: (id: string, key: string) => Promise<boolean>
}

type RelayEnv = Pick<StudioEnv, 'RUNA_RELAY' | 'RUNA_WEBHOOK_SECRET' | 'STUDIO_ORIGIN'>

const TOLD_WITHIN_MS = 10_000
const SECRET_PREFIX = 'whsec_'

const bytesOf = (text: string) => new TextEncoder().encode(text)
const base64 = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const bytesOfBase64 = (text: string): Uint8Array<ArrayBuffer> | null => {
  try {
    return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
  } catch {
    return null
  }
}

const hmacKey = (secret: string): Promise<CryptoKey> => {
  const bytes = bytesOfBase64(secret.slice(SECRET_PREFIX.length))
  if (!secret.startsWith(SECRET_PREFIX) || bytes === null)
    throw new Error('RUNA_WEBHOOK_SECRET is no Standard Webhooks secret')
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

const macOf = async (secret: string, text: string): Promise<string> =>
  base64(await crypto.subtle.sign('HMAC', await hmacKey(secret), bytesOf(text)))

/** What the key of a task signs: words that no message to the relay begins with. */
const keyWords = (id: string): string => `answer to ${id}`

const messageFor = (origin: string, task: WordsTask, key: string): string =>
  JSON.stringify({
    type: 'words.asked',
    id: task.id,
    call: task.call,
    about: task.about,
    messages: parseStored(task.messages),
    maxCharacters: task.maxCharacters,
    askedAt: task.askedAt.toISOString(),
    until: task.until?.toISOString() ?? null,
    answerTo: `${origin}${API_V1}/words/tasks/${encodeURIComponent(task.id)}/answer`,
    key,
  })

/** Runa as this studio knows her; null where she is not set up, as in development. */
export const runaRelayOf = (
  { RUNA_RELAY: address, RUNA_WEBHOOK_SECRET: secret, STUDIO_ORIGIN: origin }: RelayEnv,
  send: typeof fetch = (input, init) => fetch(input, init),
): RunaRelay | null => {
  if (!address || !secret || !origin) return null
  return {
    tell: async (task) => {
      try {
        const body = messageFor(origin, task, await macOf(secret, keyWords(task.id)))
        const seconds = Math.floor(Date.now() / 1000)
        const response = await send(address, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'webhook-id': task.id,
            'webhook-timestamp': String(seconds),
            'webhook-signature': `v1,${await macOf(secret, `${task.id}.${seconds}.${body}`)}`,
          },
          body,
          signal: AbortSignal.timeout(TOLD_WITHIN_MS),
        })
        return response.ok
          ? Result.ok(true)
          : Result.fail({ message: `the relay answered ${response.status}` })
      } catch (error) {
        return Result.fail({ message: messageOf(error) })
      }
    },
    keyHolds: async (id, key) => {
      const mac = bytesOfBase64(key)
      if (mac === null) return false
      // crypto.subtle.verify compares in constant time.
      return crypto.subtle.verify('HMAC', await hmacKey(secret), mac, bytesOf(keyWords(id)))
    },
  }
}
