import { createHmac } from 'node:crypto'
import { vi } from 'vitest'
import type { StudioEnv } from '../../server/env'

/**
 * Runa as the studio meets her: a relay that takes signed messages, and an answer brought to the address in each. What
 * she writes is up to the test; null leaves a task waiting.
 */

const RELAY = 'https://relay.test/studio/webhook'
const SECRET = btoa('a secret of thirty-two bytes, ok')

export type Told = {
  readonly id: string
  readonly call: string
  readonly about: string
  readonly messages: readonly { readonly role: string; readonly content: string }[]
  readonly maxCharacters: number
  readonly until: string | null
  readonly answerTo: string
  readonly key: string
}

type Request = (path: string, init: RequestInit) => Promise<Response>

export const runaInTests = (
  write: (told: Told) => string | null | { readonly refused: string },
) => {
  const told: Told[] = []
  let send: Request | null = null
  let isAway = false

  const bring = async (task: Told, body: object, key = task.key): Promise<Response> => {
    if (send === null) throw new Error('Runa knows no studio yet')
    return send(new URL(task.answerTo).pathname, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    })
  }

  const taken = async (init: RequestInit): Promise<Response> => {
    if (isAway) return new Response('', { status: 503 })
    const headers = new Headers(init.headers)
    const body = typeof init.body === 'string' ? init.body : ''
    const signed = `${headers.get('webhook-id')}.${headers.get('webhook-timestamp')}.${body}`
    const mac = createHmac('sha256', atob(SECRET)).update(signed).digest('base64')
    if (headers.get('webhook-signature') !== `v1,${mac}`) return new Response('', { status: 401 })
    const task = JSON.parse(body) as Told
    told.push(task)
    const words = write(task)
    if (words !== null) await bring(task, typeof words === 'string' ? { answer: words } : words)
    return new Response('{}')
  }

  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    input === RELAY ? taken(init ?? {}) : real(input, init),
  )

  return {
    env: { RUNA_RELAY: RELAY, RUNA_WEBHOOK_SECRET: `whsec_${SECRET}` } satisfies Partial<StudioEnv>,
    /** The studio she brings her answers to. */
    knows: (request: Request) => {
      send = request
    },
    told,
    bring,
    goAway: (away: boolean) => {
      isAway = away
    },
  }
}
